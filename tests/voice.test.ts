import { describe, expect, it } from 'vitest'
import { describeCommand, parseCommand, parseCommands, parseTarget, spokenUrl, spokenValue, splitInstructions } from '../src/shared/voice'

describe('voice command grammar', () => {
  it('reads clicks with role hints and ordinals', () => {
    expect(parseCommand('Click Login.')).toEqual({ kind: 'click', target: { name: 'Login' } })
    expect(parseCommand('click on the login button')).toEqual({ kind: 'click', target: { name: 'login', role: 'button' } })
    expect(parseCommand('Tap the second Add to cart button')).toEqual({ kind: 'click', target: { name: 'Add to cart', role: 'button', nth: 1 } })
    expect(parseCommand('press the last remove link')).toEqual({ kind: 'click', target: { name: 'remove', role: 'link', nth: -1 } })
    expect(parseCommand('double click the row')).toEqual({ kind: 'click', target: { name: 'row' }, double: true })
    expect(parseCommand('Okay, please click Checkout please')).toEqual({ kind: 'click', target: { name: 'Checkout' } })
  })

  it('keeps a role word that is the whole name', () => {
    expect(parseTarget('Search')).toEqual({ name: 'Search' })
    expect(parseTarget('the search box')).toEqual({ name: 'search', role: 'textbox' })
  })

  it('reads fills, selects and checkboxes', () => {
    expect(parseCommand('Type standard underscore user into the username field')).toEqual({ kind: 'fill', target: { name: 'username', role: 'textbox' }, value: 'standard_user' })
    expect(parseCommand('enter "secret_sauce" in Password')).toEqual({ kind: 'fill', target: { name: 'Password' }, value: 'secret_sauce' })
    expect(parseCommand('set the first name to John')).toEqual({ kind: 'fill', target: { name: 'first name' }, value: 'John' })
    expect(parseCommand('clear the search box')).toEqual({ kind: 'fill', target: { name: 'search', role: 'textbox' }, value: '' })
    expect(parseCommand('type hello world')).toEqual({ kind: 'type', value: 'hello world' })
    expect(parseCommand('Select Price (low to high) from the sort dropdown')).toEqual({ kind: 'select', target: { name: 'sort', role: 'combobox' }, value: 'Price (low to high)' })
    expect(parseCommand('check Remember me')).toEqual({ kind: 'check', on: true, target: { name: 'Remember me' } })
    expect(parseCommand('uncheck the newsletter checkbox')).toEqual({ kind: 'check', on: false, target: { name: 'newsletter', role: 'checkbox' } })
    expect(parseCommand('turn on dark mode')).toEqual({ kind: 'check', on: true, target: { name: 'dark mode' } })
  })

  it('reads keys and navigation', () => {
    expect(parseCommand('press enter')).toEqual({ kind: 'press', key: 'Enter' })
    expect(parseCommand('hit the escape key')).toEqual({ kind: 'press', key: 'Escape' })
    expect(parseCommand('go to saucedemo dot com')).toEqual({ kind: 'navigate', url: 'https://saucedemo.com' })
    expect(parseCommand('open https://example.com/login')).toEqual({ kind: 'navigate', url: 'https://example.com/login' })
    expect(parseCommand('navigate to localhost:3000/cart')).toEqual({ kind: 'navigate', url: 'http://localhost:3000/cart' })
    expect(parseCommand('open the cart')).toEqual({ kind: 'click', target: { name: 'cart' } })
    expect(parseCommand('go back')).toEqual({ kind: 'back' })
    expect(parseCommand('refresh the page')).toEqual({ kind: 'reload' })
    expect(parseCommand('scroll down')).toEqual({ kind: 'scroll', direction: 'down' })
    expect(parseCommand('scroll to the bottom')).toEqual({ kind: 'scroll', direction: 'bottom' })
    expect(parseCommand('scroll to the footer')).toEqual({ kind: 'scrollTo', target: { name: 'footer' } })
    expect(parseCommand('wait two seconds')).toEqual({ kind: 'wait', ms: 2000 })
  })

  it('reads assertions', () => {
    expect(parseCommand('verify text Products')).toEqual({ kind: 'assertText', text: 'Products' })
    expect(parseCommand('Make sure that the text Thank you for your order is visible')).toEqual({ kind: 'assertText', text: 'Thank you for your order' })
    expect(parseCommand('verify the URL contains inventory')).toEqual({ kind: 'assertUrl', expected: 'inventory' })
    expect(parseCommand('verify the url')).toEqual({ kind: 'assertUrl', expected: undefined })
    expect(parseCommand('check that the checkout button is visible')).toEqual({ kind: 'assertVisible', target: { name: 'checkout', role: 'button' } })
    expect(parseCommand('verify Swag Labs is displayed')).toEqual({ kind: 'assertText', text: 'Swag Labs' })
    expect(parseCommand('verify the zip field has 12345')).toEqual({ kind: 'assertValue', target: { name: 'zip', role: 'textbox' }, value: '12345' })
  })

  it('reads notes, failures and session control', () => {
    expect(parseCommand('Problem: the total is wrong')).toEqual({ kind: 'note', tag: 'problem', text: 'The total is wrong' })
    expect(parseCommand('add a question why is shipping free')).toEqual({ kind: 'note', tag: 'question', text: 'Why is shipping free' })
    expect(parseCommand('note the page loads slowly')).toEqual({ kind: 'note', tag: 'note', text: 'The page loads slowly' })
    expect(parseCommand('mark as failed because the cart is empty')).toEqual({ kind: 'fail', text: 'the cart is empty' })
    expect(parseCommand('mark fail')).toEqual({ kind: 'fail', text: '' })
    expect(parseCommand('take a screenshot')).toEqual({ kind: 'screenshot' })
    expect(parseCommand('pause recording')).toEqual({ kind: 'pause' })
    expect(parseCommand('resume')).toEqual({ kind: 'resume' })
    expect(parseCommand('stop recording')).toEqual({ kind: 'stop' })
  })

  it('returns null for things it does not understand', () => {
    expect(parseCommand('')).toBeNull()
    expect(parseCommand('what a lovely day')).toBeNull()
    expect(parseCommand('log in as the standard user')).toBeNull()
  })

  it('splits chained instructions', () => {
    expect(splitInstructions('Type standard user into Username, then click Login and verify text Products')).toEqual(['Type standard user into Username', 'click Login', 'verify text Products'])
    expect(splitInstructions('click Add to cart. Click the cart')).toEqual(['click Add to cart', 'Click the cart'])
    // "and" inside a name is kept.
    expect(splitInstructions('click Terms and Conditions')).toEqual(['click Terms and Conditions'])
    const { commands, unknown } = parseCommands('click Login then sing a song')
    expect(commands).toHaveLength(1)
    expect(unknown).toEqual(['sing a song'])
  })

  it('handles spoken URLs and values', () => {
    expect(spokenUrl('example dot com slash login')).toBe('https://example.com/login')
    expect(spokenUrl('the checkout page')).toBeNull()
    expect(spokenValue('john at sign example dot com')).toBe('john@example.com')
  })

  it('describes every command', () => {
    expect(describeCommand({ kind: 'fill', target: { name: 'Username' }, value: 'bob' })).toBe('Enter "bob" in "Username"')
    expect(describeCommand({ kind: 'assertUrl', expected: 'cart' })).toBe('Verify the URL contains "cart"')
  })
})
