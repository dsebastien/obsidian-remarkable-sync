### Features

- Draw the page template under your handwriting (#64). Turn on **Draw page templates** in the settings (off by default) to get the background of a notebook page (lines, grid, planner) in the page images and in the notebook PDF.
    - Templates from reMarkable Methods and custom templates in your cloud are downloaded when a page uses them. Nothing to set up.
    - The built-in templates of the device are not in the cloud and belong to reMarkable, so the plugin cannot include them. Copy their files from your device into a vault folder once, then enter that folder in **Template folder**. The [configuration guide](https://dsebastien.github.io/obsidian-remarkable-sync/configuration#page-templates) has the steps. Read them first if you have a Paper Pro: the copy needs developer mode, and turning that on erases the device.
    - If a template is missing, the page is saved on white, and a notice names the template.

Notebooks that are already synced do not change by themselves. Sync them by hand once.

Page images of imported PDFs still have the ink only (the annotated copy has both). An option for that is planned (#77).

### Bug Fixes

- A page image that cannot be encoded now counts as a failed page. It used to end the sync of the whole notebook.
