# Client

This folder contains the React, Vite, and Tailwind CSS frontend dependencies.

- `src/pages` contains route-level screens.
- `src/components` contains reusable interface elements.
- `src/components/ui` contains shared UI primitives, including the star rating group. This follows the shadcn component directory convention and separates primitives from feature logic.
- `src/styles.css` is the Tailwind entry point and defines the application theme.
- `src/layouts` contains shared page shells.
- `src/routes` contains React Router configuration.
- `src/services` contains Axios API clients.
- `src/assets` contains images, icons, and other static assets.

Vite builds JSX and TSX together. Run `npm --prefix client run typecheck` from the repository root to check the TypeScript components.

To add shadcn through its CLI, configure `@/*` to point to `src/*` in the client TypeScript and Vite configs, then run `npx shadcn@latest init` from `client/`. Use the existing Tailwind entry point and `src/components/ui` when configuring the project. See the [shadcn Vite setup guide](https://ui.shadcn.com/docs/installation/vite).
