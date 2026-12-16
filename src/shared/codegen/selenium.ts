import { commentText, cssAttr, pickLocator } from '@shared/locators'
import type { Locator } from '@shared/types'
import type { GeneratedFile } from '@shared/codegen/playwright'
import { ident, type Op, type Plan, type Target, type Value } from '@shared/codegen/plan'

export type SeleniumLang = 'java' | 'python' | 'csharp'

/** XPath string literal that survives both quote kinds. */
export function xq(s: string): string {
  if (!s.includes("'")) return `'${s}'`
  if (!s.includes('"')) return `"${s}"`
  return `concat(${s
    .split("'")
    .map((p) => `'${p}'`)
    .join(`, "'", `)})`
}

const css = (s: string) => ({ by: 'css' as const, value: s })
const xp = (s: string) => ({ by: 'xpath' as const, value: s })

/** Map a recorded locator to a Selenium By (CSS where possible, XPath for text and roles). */
export function seleniumBy(t: Target): { by: 'css' | 'xpath'; value: string } {
  const usable = t.locators.filter((l) => l.kind !== 'screen')
  const shortCss = usable.find((l) => l.kind === 'css' && /^(#[\w-]+|[a-z]*\[[\w-]+="[^"]+"\])$/.test(l.value))
  const order: Locator['kind'][] = ['testid', 'role', 'label', 'placeholder', 'alt', 'title', 'text', 'css']
  const l = pickLocator(usable, order)
  if (l?.kind === 'testid') return css(`[${l.attribute ?? 'data-testid'}="${cssAttr(l.value)}"]`)
  if (shortCss && shortCss.kind === 'css') return css(shortCss.value)
  if (!l) return css('body')
  switch (l.kind) {
    case 'role': {
      const n = l.name
      if (!n) return css(`[role="${cssAttr(l.role)}"]`)
      if (l.role === 'button')
        return xp(`//button[normalize-space()=${xq(n)}] | //input[(@type='submit' or @type='button' or @type='reset') and @value=${xq(n)}] | //*[@role='button' and (normalize-space()=${xq(n)} or @aria-label=${xq(n)})]`)
      if (l.role === 'link') return xp(`//a[normalize-space()=${xq(n)} or @aria-label=${xq(n)}]`)
      if (l.role === 'heading') return xp(`//*[self::h1 or self::h2 or self::h3 or self::h4 or self::h5 or self::h6][normalize-space()=${xq(n)}]`)
      if (['textbox', 'searchbox', 'combobox', 'spinbutton', 'checkbox', 'radio'].includes(l.role))
        return xp(`//*[@aria-label=${xq(n)} or @placeholder=${xq(n)} or @id=//label[normalize-space()=${xq(n)}]/@for]`)
      return xp(`//*[@role=${xq(l.role)}][normalize-space()=${xq(n)} or @aria-label=${xq(n)}]`)
    }
    case 'label':
      return xp(`//*[@id=//label[normalize-space()=${xq(l.value)}]/@for] | //label[normalize-space()=${xq(l.value)}]//*[self::input or self::select or self::textarea]`)
    case 'placeholder':
      return css(`[placeholder="${cssAttr(l.value)}"]`)
    case 'alt':
      return css(`[alt="${cssAttr(l.value)}"]`)
    case 'title':
      return css(`[title="${cssAttr(l.value)}"]`)
    case 'text':
      return xp(`//*[text()[normalize-space()=${xq(l.value)}]]`)
    case 'css':
      return css(l.value)
    case 'xpath':
      return xp(l.value)
    default:
      return css('body')
  }
}

const py = (s: string) => JSON.stringify(s)
/** C# string literal: quotes, backslashes and every control character escaped. */
const cs = (s: string) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}"`
/** Java string literal. Java turns \\uXXXX into raw characters before parsing, so control characters use octal escapes. */
const java = (s: string) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\u0000-\u001f\u007f]/g, (c) => `\\${c.charCodeAt(0).toString(8).padStart(3, '0')}`)}"`

function byCode(lang: SeleniumLang, t: Target): string {
  const b = seleniumBy(t)
  if (lang === 'java') return b.by === 'css' ? `By.cssSelector(${java(b.value)})` : `By.xpath(${java(b.value)})`
  if (lang === 'python') return b.by === 'css' ? `(By.CSS_SELECTOR, ${py(b.value)})` : `(By.XPATH, ${py(b.value)})`
  return b.by === 'css' ? `By.CssSelector(${cs(b.value)})` : `By.XPath(${cs(b.value)})`
}

function valueCode(lang: SeleniumLang, v: Value): string {
  if (v.kind === 'env') return lang === 'java' ? `System.getenv().getOrDefault(${java(v.name)}, "")` : lang === 'python' ? `os.environ.get(${py(v.name)}, "")` : `Environment.GetEnvironmentVariable(${cs(v.name)}) ?? ""`
  if (v.kind === 'data') return lang === 'java' ? java(v.sample) : lang === 'python' ? `row[${py(v.key)}]` : cs(v.sample)
  return lang === 'java' ? java(v.value) : lang === 'python' ? py(v.value) : cs(v.value)
}

const JAVA_KEYS: Record<string, string> = { Enter: 'Keys.ENTER', Escape: 'Keys.ESCAPE', Tab: 'Keys.TAB' }
const PY_KEYS: Record<string, string> = { Enter: 'Keys.ENTER', Escape: 'Keys.ESCAPE', Tab: 'Keys.TAB' }
const CS_KEYS: Record<string, string> = { Enter: 'Keys.Enter', Escape: 'Keys.Escape', Tab: 'Keys.Tab' }

function body(lang: SeleniumLang, ops: Op[], line: (t: string, id?: string) => void, ind: string) {
  const L = (t: Target) => byCode(lang, t)
  const el = (t: Target) => (lang === 'java' ? `el(${L(t)})` : lang === 'python' ? `el(driver, ${L(t)})` : `El(${L(t)})`)
  const vis = (t: Target) => (lang === 'java' ? `visible(${L(t)})` : lang === 'python' ? `visible(driver, ${L(t)})` : `Visible(${L(t)})`)
  const semi = lang === 'python' ? '' : ';'
  for (const op of ops) {
    const id = 'stepId' in op ? op.stepId : undefined
    switch (op.kind) {
      case 'goto':
        line(`${ind}${lang === 'csharp' ? `driver.Navigate().GoToUrl(${cs(op.url)})` : lang === 'java' ? `driver.get(${java(op.url)})` : `driver.get(${py(op.url)})`}${semi}`, id)
        break
      case 'click':
      case 'check':
      case 'uncheck':
        if (op.kind === 'click') line(`${ind}${el(op.target)}.${lang === 'csharp' ? 'Click' : 'click'}()${semi}`, id)
        else
          line(
            lang === 'python'
              ? `${ind}e = el(driver, ${L(op.target)})\n${ind}if e.is_selected() != ${op.kind === 'check' ? 'True' : 'False'}: e.click()`
              : lang === 'java'
                ? `${ind}{ WebElement e = el(${L(op.target)}); if (e.isSelected() != ${op.kind === 'check'}) e.click(); }`
                : `${ind}{ var e = El(${L(op.target)}); if (e.Selected != ${op.kind === 'check'}) e.Click(); }`,
            id,
          )
        break
      case 'dblclick':
        line(
          lang === 'python'
            ? `${ind}ActionChains(driver).double_click(el(driver, ${L(op.target)})).perform()`
            : lang === 'java'
              ? `${ind}new Actions(driver).doubleClick(el(${L(op.target)})).perform();`
              : `${ind}new Actions(driver).DoubleClick(El(${L(op.target)})).Perform();`,
          id,
        )
        break
      case 'fill':
        if (lang === 'python') line(`${ind}e = el(driver, ${L(op.target)})\n${ind}e.clear()\n${ind}e.send_keys(${valueCode(lang, op.value)})`, id)
        else if (lang === 'java') line(`${ind}{ WebElement e = el(${L(op.target)}); e.clear(); e.sendKeys(${valueCode(lang, op.value)}); }`, id)
        else line(`${ind}{ var e = El(${L(op.target)}); e.Clear(); e.SendKeys(${valueCode(lang, op.value)}); }`, id)
        break
      case 'select':
        if (lang === 'python') line(`${ind}Select(el(driver, ${L(op.target)})).select_by_value(${valueCode(lang, op.value)})`, id)
        else if (lang === 'java') line(`${ind}new Select(el(${L(op.target)})).selectByValue(${valueCode(lang, op.value)});`, id)
        else line(`${ind}new SelectElement(El(${L(op.target)})).SelectByValue(${valueCode(lang, op.value)});`, id)
        break
      case 'press': {
        const key = lang === 'java' ? (JAVA_KEYS[op.key] ?? java(op.key)) : lang === 'python' ? (PY_KEYS[op.key] ?? py(op.key)) : (CS_KEYS[op.key] ?? cs(op.key))
        if (!op.target) line(lang === 'python' ? `${ind}ActionChains(driver).send_keys(${key}).perform()` : lang === 'java' ? `${ind}new Actions(driver).sendKeys(${key}).perform();` : `${ind}new Actions(driver).SendKeys(${key}).Perform();`, id)
        else line(`${ind}${el(op.target)}.${lang === 'csharp' ? 'SendKeys' : lang === 'java' ? 'sendKeys' : 'send_keys'}(${key})${semi}`, id)
        break
      }
      case 'upload':
        line(`${ind}${lang === 'python' ? '# ' : '// '}Upload ${op.file}: send the absolute path of a fixture file to the input`, id)
        break
      case 'expectVisible':
        line(lang === 'python' ? `${ind}assert ${vis(op.target)}.is_displayed()` : lang === 'java' ? `${ind}assertTrue(${vis(op.target)}.isDisplayed());` : `${ind}Assert.That(${vis(op.target)}.Displayed, Is.True);`, id)
        break
      case 'expectText':
        line(
          lang === 'python'
            ? `${ind}assert ${py(op.expected)} in ${vis(op.target)}.text`
            : lang === 'java'
              ? `${ind}assertTrue(${vis(op.target)}.getText().contains(${java(op.expected)}));`
              : `${ind}Assert.That(${vis(op.target)}.Text, Does.Contain(${cs(op.expected)}));`,
          id,
        )
        break
      case 'expectValue':
        line(
          lang === 'python'
            ? `${ind}assert ${vis(op.target)}.get_attribute("value") == ${py(op.expected)}`
            : lang === 'java'
              ? `${ind}assertEquals(${java(op.expected)}, ${vis(op.target)}.getAttribute("value"));`
              : `${ind}Assert.That(${vis(op.target)}.GetAttribute("value"), Is.EqualTo(${cs(op.expected)}));`,
          id,
        )
        break
      case 'expectUrl':
        line(
          lang === 'python'
            ? `${ind}WebDriverWait(driver, 10).until(EC.url_to_be(${py(op.url)}))`
            : lang === 'java'
              ? `${ind}wait.until(ExpectedConditions.urlToBe(${java(op.url)}));`
              : `${ind}wait.Until(d => d.Url == ${cs(op.url)});`,
          id,
        )
        break
      case 'comment':
        line(`${ind}${lang === 'python' ? '#' : '//'} ${commentText(op.text)}`, id)
        break
    }
  }
}

export function generateSelenium(plan: Plan, lang: SeleniumLang): { files: GeneratedFile[]; main: GeneratedFile; stepLines: Record<string, number> } {
  const lines: string[] = []
  const stepLines: Record<string, number> = {}
  const line = (t: string, id?: string) => {
    for (const part of t.split('\n')) lines.push(part)
    if (id && stepLines[id] === undefined) stepLines[id] = lines.length - t.split('\n').length + 1
  }
  const cls = ident(plan.title, 'pascal') + 'Test'
  if (lang === 'java') {
    line(`// Generated by Tracewise from session "${commentText(plan.title)}". Review before committing.`)
    line('package tracewise;')
    line('')
    line('import java.time.Duration;')
    line('import org.junit.jupiter.api.*;')
    line('import org.openqa.selenium.*;')
    line('import org.openqa.selenium.chrome.ChromeDriver;')
    line('import org.openqa.selenium.interactions.Actions;')
    line('import org.openqa.selenium.support.ui.*;')
    line('import static org.junit.jupiter.api.Assertions.*;')
    line('')
    line(`class ${cls} {`)
    line('  WebDriver driver;')
    line('  WebDriverWait wait;')
    line('')
    line('  @BeforeEach')
    line('  void setUp() {')
    line('    driver = new ChromeDriver();')
    line('    wait = new WebDriverWait(driver, Duration.ofSeconds(10));')
    line('  }')
    line('')
    line('  @AfterEach')
    line('  void tearDown() { if (driver != null) driver.quit(); }')
    line('')
    line('  WebElement el(By by) { return wait.until(ExpectedConditions.elementToBeClickable(by)); }')
    line('  WebElement visible(By by) { return wait.until(ExpectedConditions.visibilityOfElementLocated(by)); }')
    line('')
    line('  @Test')
    line(`  void ${ident(plan.title, 'camel')}() {`)
    body('java', plan.ops, line, '    ')
    line('  }')
    line('}')
    line('')
    const main = { path: `src/test/java/tracewise/${cls}.java`, content: lines.join('\n') }
    return { files: [main], main, stepLines }
  }
  if (lang === 'python') {
    const data = Object.keys(plan.data).length > 0 && plan.ops.some((o) => 'value' in o && o.value.kind === 'data')
    line(`# Generated by Tracewise from session "${commentText(plan.title)}". Review before committing.`)
    line('import os')
    line('import pytest')
    line('from selenium import webdriver')
    line('from selenium.webdriver.common.action_chains import ActionChains')
    line('from selenium.webdriver.common.by import By')
    line('from selenium.webdriver.common.keys import Keys')
    line('from selenium.webdriver.support import expected_conditions as EC')
    line('from selenium.webdriver.support.ui import Select, WebDriverWait')
    line('')
    if (data) line(`ROWS = ${JSON.stringify([plan.data])}`)
    line('')
    line('@pytest.fixture')
    line('def driver():')
    line('    d = webdriver.Chrome()')
    line('    yield d')
    line('    d.quit()')
    line('')
    line('def el(driver, locator):')
    line('    return WebDriverWait(driver, 10).until(EC.element_to_be_clickable(locator))')
    line('')
    line('def visible(driver, locator):')
    line('    return WebDriverWait(driver, 10).until(EC.visibility_of_element_located(locator))')
    line('')
    if (data) line('@pytest.mark.parametrize("row", ROWS)')
    line(`def test_${ident(plan.title, 'snake')}(driver${data ? ', row' : ''}):`)
    body('python', plan.ops, line, '    ')
    line('')
    const main = { path: `tests/test_${ident(plan.title, 'snake')}.py`, content: lines.join('\n') }
    return { files: [main], main, stepLines }
  }
  line(`// Generated by Tracewise from session "${commentText(plan.title)}". Review before committing.`)
  line('using System;')
  line('using NUnit.Framework;')
  line('using OpenQA.Selenium;')
  line('using OpenQA.Selenium.Chrome;')
  line('using OpenQA.Selenium.Interactions;')
  line('using OpenQA.Selenium.Support.UI;')
  line('')
  line('namespace Tracewise.Tests;')
  line('')
  line(`public class ${cls}`)
  line('{')
  line('    private IWebDriver driver = null!;')
  line('    private WebDriverWait wait = null!;')
  line('')
  line('    [SetUp]')
  line('    public void SetUp()')
  line('    {')
  line('        driver = new ChromeDriver();')
  line('        wait = new WebDriverWait(driver, TimeSpan.FromSeconds(10));')
  line('    }')
  line('')
  line('    [TearDown]')
  line('    public void TearDown() => driver.Quit();')
  line('')
  line('    private IWebElement El(By by) => wait.Until(d => { var e = d.FindElement(by); return e.Displayed && e.Enabled ? e : null; })!;')
  line('    private IWebElement Visible(By by) => wait.Until(d => { var e = d.FindElement(by); return e.Displayed ? e : null; })!;')
  line('')
  line('    [Test]')
  line(`    public void ${ident(plan.title, 'pascal')}()`)
  line('    {')
  body('csharp', plan.ops, line, '        ')
  line('    }')
  line('}')
  line('')
  const main = { path: `Tests/${cls}.cs`, content: lines.join('\n') }
  return { files: [main], main, stepLines }
}
