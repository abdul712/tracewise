// Example Tracewise plugin: adds a Markdown export and logs failures.
/** @param {import('@tracewise/plugin-sdk').TracewisePluginApi} api */
exports.activate = (api) => {
  api.registerExporter({
    id: 'markdown',
    name: 'Markdown summary',
    extension: 'md',
    render: ({ session, steps, defects }) =>
      [
        `# ${session.title}`,
        '',
        ...steps.map((s) => `${s.index + 1}. ${s.status === 'failed' ? '❌' : '✅'} ${s.description}`),
        '',
        defects.length ? '## Defects' : '',
        ...defects.map((d) => `- ${d.title}${d.trackerKey ? ` (${d.trackerKey})` : ''}`),
      ].join('\n'),
  })
  api.on('on-failure', (step) => api.log(`Step ${step.index + 1} failed: ${step.flags.join('; ')}`))
}
