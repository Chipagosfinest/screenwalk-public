# Screenwalk Studio

> Map the UI you actually built. See every discovered screen and path, review the real interface, and copy precise changes to your coding agent.

Screenwalk Studio (https://screenwalk.app) is the interactive map produced by the Screenwalk CLI. This page shows a demo map; run Screenwalk against your own app to get a map of your interface.

## What the map shows

- **Actual UI, not route boxes:** Inspect captured desktop and mobile screens on the same canvas as the paths between them.
- **Browser proof, not agent claims:** See which screens rendered, which exist only in code, and which still need a recorded path.
- **Built for the review loop:** Click a screen, say what should change and what done means, then copy a bounded handoff into your coding agent.

## Map your own app

Start your app locally, then point Screenwalk at its source directory and running URL:

```sh
npx screenwalk /absolute/path/to/app --url http://127.0.0.1:3000
```

Screenwalk scans the source for routes, records real screens in a browser, and opens Studio with the resulting map.

## Documentation

- [Screenwalk documentation](https://screenwalk.dev/)
- [Quickstart](https://screenwalk.dev/guide/quickstart)
- [CLI reference](https://screenwalk.dev/reference/cli)
- [Supported apps and limits](https://screenwalk.dev/reference/support)
- [Agent index for this site](https://screenwalk.app/llms.txt)
