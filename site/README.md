# OpenSync site

The landing page for OpenSync (the public name of `openroute`), a Next.js app.

```sh
npm install
npm run dev     # http://localhost:3000
npm run build
```

- `src/components/HeroNetwork.tsx`: the Three.js routing network in the hero. It is built in code, with no downloaded models or textures.
- `src/lib/site.ts`: links, download URLs, the CLI name and the default routes. Change them here.
- All demo panels (usage, fallback trace, the desktop app) use sample data and are labelled that way.
