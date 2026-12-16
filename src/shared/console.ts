/**
 * Console messages that the browser itself writes about a page (policy
 * violations, deprecations, interventions) rather than errors the page logs.
 * Chrome reports some of them at error level, for example
 * "Permissions policy violation: unload is not allowed in this document." on
 * any page that registers an `unload` handler. They say nothing about whether
 * the app works, so they are kept as warnings and never fail a step or a replay.
 */
const BROWSER_NOTICES: RegExp[] = [
  /^\s*Permissions policy violation\b/i,
  /^\s*\[(Deprecation|Intervention|Violation)\]/i,
  /^\s*Error with (Permissions|Feature|Document)-Policy header\b/i,
  /^\s*Unrecognized feature: '[^']*'\.?\s*$/i,
  /^\s*Potential permissions policy violation\b/i,
  /\b(is|are) deprecated and will be removed\b/i,
  /^\s*(Third-party cookie|Chrome is moving towards a new experience that allows users to choose to browse without third-party cookies)/i,
]

/** True for console messages the browser emits about policy, deprecations or interventions. */
export function isBrowserNotice(text: string): boolean {
  const first = text.split('\n', 1)[0]
  return BROWSER_NOTICES.some((re) => re.test(first))
}

/** Whether a console message of this type and text should fail the step or replay. */
export function consoleFails(type: string, text: string, failOnConsoleError = true): boolean {
  return type === 'error' && failOnConsoleError && !isBrowserNotice(text)
}
