# Markdown libraries

Markdown libraries: read a folder of notes with wiki links, backlinks and a link graph, and let agents search it.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the page's component tests in a real browser, from a copy of the plugin without its
`node_modules` (a server refuses to build a plugin that has the API under its own `node_modules`): it needs Chrome or
Chromium (`CHROMIUM_BIN` names one it doesn't find by itself). The same copy is what the server and worker tests
build (`test/subject.ts`).
