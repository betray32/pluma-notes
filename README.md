<p align="center"><img src="docs/banner.svg" width="100%" alt="Pluma Notes: beautiful Markdown notes, on your own disk"></p>

# Pluma Notes

A desktop notes app for Windows and macOS. Every note is a plain Markdown file in a folder you choose: no account, no database, no lock-in.

![Pluma Notes showing a note in the Electric blue theme](docs/screenshot.png)

## Features

- **Rich editor**: headings, text sizes, colors, highlights, checklists, tables, images, attachments and code blocks with syntax colors. Type `/` to insert.
- **Notebooks, tags and shortcuts**: create, rename, move, drag and delete. The tag list folds away when you don't need it. Deleted notes go to a trash you can restore from.
- **Archive**: put away a note or a whole notebook without deleting it. Archived notes leave your lists but stay searchable, and come back in one click. Archived notebooks look like boxes whose lids lift to show what's inside, and notes look like folders.
- **Search and command palette**: finds text in every note, with or without accents. Open it with `Ctrl+K` or `⌘K`.
- **Notebook board**: every notebook as a tile with its latest notes, plus a sidebar that folds into icons.
- **Notebook analyzer**: totals, most and least, notes per year and tidying suggestions such as duplicates, misplaced notes and similar tags. It runs on your computer.
- **Calendar, daily note and reminders**: see what you wrote each day and get notified when a note is due.
- **11 themes**, animations you can turn off, and a focus mode.
- **Keyboard shortcuts** you can change in Settings.
- **Optional PIN**: Pluma can ask for a 4 to 8 digit PIN when it opens, and lock itself when idle.
- **English and Spanish**, switchable at any time.
- **Careful with your files**: each edit keeps a previous version, and Pluma warns you if another program changed the note. Notes tagged `credentials` hide their preview in lists.

## Download

Get the installer for your system from the [latest release](../../releases/latest).

| System | File |
| --- | --- |
| Windows, 64-bit | `PlumaNotes-<version>-win-x64.exe` |
| macOS, Apple silicon | `PlumaNotes-<version>-mac-arm64.dmg` |

The installers have no paid developer certificate, so your system may ask you to confirm the first time. On Windows, choose **More info → Run anyway**. On macOS, Control-click the app and choose **Open**, or allow it in **System Settings → Privacy & Security**.

## Run from source

Requires [Node.js](https://nodejs.org) 20 or later.

```bash
npm install
npm start
```

Pluma opens with sample notes in `Documents/Pluma`. Pick another folder in **Settings → General**.

| Command | What it does |
| --- | --- |
| `npm start` | Builds the interface and opens the app |
| `npm run web` | Serves the app at `http://localhost:4321` |
| `npm test` | Runs the tests |
| `npm run dist` | Builds the installer for your system into `release/` |

## PIN

Turn it on in **Settings → Security**. The PIN protects the app on that computer. It does not encrypt your files, so anyone who can open the notes folder can still read them. While a PIN is on, system notifications never show note titles.

If you forget it, close Pluma, delete `pin.json` and open Pluma again. Your notes are not affected.

| System | File |
| --- | --- |
| Windows | `%APPDATA%\pluma-notes\pin.json` |
| macOS | `~/Library/Application Support/pluma-notes/pin.json` |
| `npm run web` | `.pluma/pin.json` in your user folder |

## How notes are stored

```
My notes/
  Recipes/
    Country bread.md
    adjuntos/          attachments
  .historial/          previous versions
  .papelera/           trash
```

## How it works

A small Node.js server with no framework reads and writes the files, and Electron shows the interface. The server only listens on `127.0.0.1`, rejects requests from other sites, and blocks paths outside your notes folder. The interface is plain JavaScript with [TipTap](https://tiptap.dev), bundled by [esbuild](https://esbuild.github.io).

## License

[MIT](LICENSE)
