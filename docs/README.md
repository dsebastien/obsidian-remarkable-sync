---
title: Overview
nav_order: 1
permalink: /
---

# Remarkable Synchronizer

Connect your reMarkable tablet to Obsidian. Sync notebook pages as images with full folder hierarchy preserved.

## Key Features

- Connect to reMarkable cloud with a one-time code
- Support for self-hosted [rmfakecloud](https://github.com/ddvk/rmfakecloud) servers
- Browse notebooks in a sidebar panel with folder hierarchy
- Sync individual, selected, or all notebooks at once with status tracking
- Sync one notebook by name from a script or an AI agent, through [Obsidian's command line](usage.md#syncing-from-the-command-line)
- Fuzzy search and filtering across notebooks
- Render pages as JPEG, PNG, or WebP images with configurable quality
- Export each notebook as a PDF
- Sync annotated PDFs as the original document plus a copy with your ink drawn on it, text still selectable
- Turn text highlights into real PDF annotations, with an optional markdown note quoting them
- Extract keyboard-typed text into searchable markdown notes with working `[[wikilinks]]`
- Import local `.rmdoc` files without a cloud connection
- Desktop is fully supported
- Mobile (iOS/Android) is **experimental** — page rendering uses `OffscreenCanvas`, which needs iOS 16.4 or later

## Quick Start

1. Install the plugin and enable it
2. Run **"Connect to reMarkable cloud"** command
3. Enter your code from [my.remarkable.com](https://my.remarkable.com/device/desktop/connect)
4. Open the reMarkable panel from the ribbon icon or command palette
5. Click sync on any notebook to download its pages as images

## Mobile

Mobile support is **experimental** as of 1.14.0 and needs testing on real devices. Please report what you find.

| Platform                        | Status                                    |
| ------------------------------- | ----------------------------------------- |
| Desktop (Windows, macOS, Linux) | Fully supported                           |
| Android                         | Works, still unconfirmed on real hardware |
| iPhone / iPad                   | Needs **iOS 16.4 or later**               |

In 1.14.0 the panel's icon buttons rendered blank on Android tablets and iPad. Fixed in 1.15.0 — verified against Obsidian's mobile emulation rather than a physical device, so hardware reports are still very welcome.

Page rendering uses `OffscreenCanvas`, which arrived in iOS 16.4. On older versions the plugin tells you so directly rather than silently producing empty notebooks.

Notes for mobile:

- Automatic background sync stays **off** by default. Turning it on will use mobile data and battery.
- Importing a `.rmdoc` file relies on the system file picker, which may not offer `.rmdoc` files on iOS. Cloud sync is unaffected.
- Your credentials are stored per vault. See [Configuration](configuration.md#authentication).

If something does not work, please [open an issue](https://github.com/dsebastien/obsidian-remarkable-sync/issues) with your device, OS version, and what you saw.

## About

Created by [Sébastien Dubois](https://dsebastien.net).

<!-- other-plugins:start -->

## My other Obsidian plugins

| Plugin                                                                                                        | What it does                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Agentic Resource Discovery Server](https://github.com/dsebastien/obsidian-agentic-resource-discovery-server) | Local-first Agentic Resource Discovery publisher and registry that serves your AI skills and tools to agents over a local HTTP and MCP server |
| [Book Exporter](https://github.com/dsebastien/obsidian-book-exporter)                                         | Export books (one manifest note + linked chapter notes) to EPUB and PDF via Pandoc                                                            |
| [Bookshelf Base](https://github.com/dsebastien/obsidian-bookshelf)                                            | Display your notes as a visual bookshelf via a custom Bases view                                                                              |
| [Dataview Serializer](https://github.com/dsebastien/obsidian-dataview-serializer)                             | Serialize Dataview queries to Markdown, and keep the Markdown representation up to date                                                       |
| [Expander](https://github.com/dsebastien/obsidian-expander)                                                   | Replace variables across your vault using HTML comment markers. Supports static values and dynamic functions                                  |
| [Ghost Publish](https://github.com/dsebastien/obsidian-ghost-publish)                                         | Publish your vault notes to a Ghost blog with configurable presets for tags, newsletters, and frontmatter conventions                         |
| [Graph Explorer Base View](https://github.com/dsebastien/obsidian-graph-explorer-base-view)                   | A custom Bases view that renders notes as an interactive force-directed graph with explored/unexplored tracking                               |
| [Hidden Folders Access](https://github.com/dsebastien/obsidian-hidden-folders-access)                         | Index hidden root-level folders (e.g. .claude) so they appear in the file tree, metadata cache, and Bases                                     |
| [Journal Bases](https://github.com/dsebastien/obsidian-journal-base)                                          | Custom Base views for journaling and periodic reviews                                                                                         |
| [Kanban Action Planner](https://github.com/dsebastien/obsidian-kanban-action-planner)                         | Render your notes as configurable Kanban boards and calendars inside Bases, with statuses, ordering, relationships, and scheduling            |
| [Life Tracker](https://github.com/dsebastien/obsidian-life-tracker-base-view)                                 | Capture and visualize the data that matters in your life                                                                                      |
| [Note Village](https://github.com/dsebastien/obsidian-note-village)                                           | A 2D pixel art village where your notes become villagers you can explore and chat with using AI                                               |
| [Obsidian Starter Kit](https://github.com/DeveloPassion/obsidian-starter-kit-plugin)                          | Adds strong typing support and powerful automation support for notes                                                                          |
| [Replicate](https://github.com/dsebastien/obsidian-replicate)                                                 | Use AI models with ease via the Replicate.com integration                                                                                     |
| [REST and MCP server](https://github.com/dsebastien/obsidian-cli-rest)                                        | Exposes CLI commands as RESTful API endpoints and an MCP server for AI tool integration                                                       |
| [Time Machine](https://github.com/dsebastien/obsidian-time-machine)                                           | Browse, compare, and restore previous versions of your notes using built-in file-recovery snapshots                                           |
| [Transcriber](https://github.com/dsebastien/obsidian-transcriber)                                             | Transcribe images to markdown using Ollama vision models                                                                                      |
| [Typefully](https://github.com/dsebastien/obsidian-typefully)                                                 | Publish social media posts with ease using the Typefully integration                                                                          |
| [Update Time](https://github.com/dsebastien/obsidian-update-time)                                             | Automatically update front matter to include creation and last update times                                                                   |

Everything I build is documented in [my newsletter](https://dsebastien.net/newsletter) and on [my YouTube channel](https://youtube.com/@dsebastien).
<!-- other-plugins:end -->

<!-- support-cta -->

## News & support

To stay up to date about this plugin, Obsidian in general, personal knowledge management and note-taking:

- Subscribe to [my newsletter](https://dsebastien.net/newsletter)
- Subscribe to [my YouTube channel](https://youtube.com/@dsebastien)
- Join the [Knowii community](https://www.store.dsebastien.net/product/knowii-community/) and learn to organize your notes and put your knowledge to work, together with fellow knowledge workers

If this plugin is useful to you, here are the best ways to support my work ❤️:

- [Join the Knowii community](https://www.store.dsebastien.net/product/knowii-community/)
- [Become a GitHub Sponsor](https://github.com/sponsors/dsebastien)
- [Buy me a coffee](https://www.buymeacoffee.com/dsebastien)
- [Subscribe to my YouTube channel](https://youtube.com/@dsebastien)
- [Check out my products](https://store.dsebastien.net)
