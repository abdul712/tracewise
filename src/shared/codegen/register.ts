import type { FrameworkGenerator, GeneratedFile, Plan, ScriptSettings } from '@shared/codegen'
import { registerGenerator } from '@shared/codegen'
import type { ScriptFramework } from '@shared/types'
import { generateCypress } from './cypress'
import { generateSelenium } from './selenium'

/** Project files for Cypress and Selenium (Java, Python, C#). */
function scaffold(fw: ScriptFramework): FrameworkGenerator['scaffold'] {
  return (plan: Plan, _s: ScriptSettings, { baseURL, readme }) => {
    const vars = plan.envVars
    const files: GeneratedFile[] = []
    if (fw === 'cypress') {
      files.push({
        path: 'package.json',
        content: JSON.stringify({ name: plan.slug, private: true, scripts: { test: 'cypress run', open: 'cypress open' }, devDependencies: { cypress: '^14.0.0' } }, null, 2) + '\n',
      })
      files.push({
        path: 'cypress.config.js',
        content: `const { defineConfig } = require('cypress')\n\nmodule.exports = defineConfig({\n  e2e: {\n    baseUrl: '${baseURL}',\n    supportFile: false,\n  },\n})\n`,
      })
      if (vars.length) files.push({ path: 'cypress.env.example.json', content: JSON.stringify(Object.fromEntries(vars.map((v) => [v, ''])), null, 2) + '\n' })
      files.push({ path: '.gitignore', content: 'node_modules/\ncypress/videos/\ncypress/screenshots/\ncypress.env.json\n' })
      files.push(readme('npx cypress run', 'npm install'))
    } else if (fw === 'selenium-java') {
      files.push({
        path: 'pom.xml',
        content: `<?xml version="1.0" encoding="UTF-8"?>
  <project xmlns="http://maven.apache.org/POM/4.0.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>
    <groupId>tracewise</groupId>
    <artifactId>${plan.slug}</artifactId>
    <version>1.0.0</version>
    <properties>
      <maven.compiler.release>17</maven.compiler.release>
      <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    </properties>
    <dependencies>
      <dependency><groupId>org.seleniumhq.selenium</groupId><artifactId>selenium-java</artifactId><version>4.27.0</version></dependency>
      <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.11.4</version><scope>test</scope></dependency>
    </dependencies>
    <build>
      <plugins>
        <plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin>
      </plugins>
    </build>
  </project>
  `,
      })
      files.push({ path: '.gitignore', content: 'target/\n.env\n' })
      files.push(readme('mvn test', '# Requires Java 17+ and Chrome'))
    } else if (fw === 'selenium-python') {
      files.push({ path: 'requirements.txt', content: 'selenium>=4.27\npytest>=8\n' })
      files.push({ path: '.gitignore', content: '__pycache__/\n.pytest_cache/\n.env\n' })
      files.push(readme('pytest', 'pip install -r requirements.txt'))
    } else {
      files.push({
        path: 'Tracewise.Tests.csproj',
        content: `<Project Sdk="Microsoft.NET.Sdk">
    <PropertyGroup>
      <TargetFramework>net8.0</TargetFramework>
      <Nullable>enable</Nullable>
      <IsPackable>false</IsPackable>
    </PropertyGroup>
    <ItemGroup>
      <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.12.0" />
      <PackageReference Include="NUnit" Version="4.3.2" />
      <PackageReference Include="NUnit3TestAdapter" Version="4.6.0" />
      <PackageReference Include="Selenium.WebDriver" Version="4.27.0" />
      <PackageReference Include="Selenium.Support" Version="4.27.0" />
    </ItemGroup>
  </Project>
  `,
      })
      files.push({ path: '.gitignore', content: 'bin/\nobj/\nTestResults/\n.env\n' })
      files.push(readme('dotnet test', '# Requires the .NET 8 SDK and Chrome'))
    }
    return files
  }
}

/** Register the Cypress and Selenium generators with the core code generator. */
export function registerFrameworks() {
  registerGenerator('cypress', { generate: (plan, s) => generateCypress(plan, s.dataDriven), scaffold: scaffold('cypress') })
  registerGenerator('selenium-java', { generate: (plan) => generateSelenium(plan, 'java'), scaffold: scaffold('selenium-java') })
  registerGenerator('selenium-python', { generate: (plan) => generateSelenium(plan, 'python'), scaffold: scaffold('selenium-python') })
  registerGenerator('selenium-csharp', { generate: (plan) => generateSelenium(plan, 'csharp'), scaffold: scaffold('selenium-csharp') })
}
