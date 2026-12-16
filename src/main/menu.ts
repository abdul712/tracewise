import { app, Menu, shell, type MenuItemConstructorOptions } from 'electron'
import { showMainWindow } from './windows'

/**
 * macOS application menu. Electron's default menu links its Help items to electronjs.org;
 * this one opens the in-app guides instead. Windows and Linux have no menu bar (F1 opens Help).
 */
export function setAppMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null)
    return
  }
  const open = (route: string) => () => showMainWindow(route)
  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: open('/settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Tracewise Guides', accelerator: 'F1', click: open('/help') },
        { label: 'Quick Start', click: open('/help/quick-start') },
        { label: 'Keyboard Shortcuts', click: open('/help/keyboard-shortcuts') },
        { label: 'Troubleshooting', click: open('/help/troubleshooting') },
        { type: 'separator' },
        { label: 'Report an Issue', click: () => void shell.openExternal('https://github.com/abdul712/tracewise/issues') },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
