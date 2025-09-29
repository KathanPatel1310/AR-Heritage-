# Project Overview

- Web app lives in `Web_Components/` (Next.js 14 + Tailwind).
- Deploys via Netlify using `netlify.toml` at repository root.

## Local development

```bash
cd Web_Components
npm install
npm run dev
```

## Deploy on Netlify

Connect the repository, ensure environment variables from `.env.local` are set in Netlify Site settings, and deploy. The build base is `Web_Components`.
