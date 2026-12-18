# MTKD4SER Enterprise QA Dashboard

React + Vite + TypeScript frontend for the MTKD4SER Edge AI Speech Emotion Recognition platform.

## Features
- **JWT Auth & 3-Role RBAC** (`agent`, `qa`, `admin`) (demo-account buttons appear in `npm run dev` builds only, for a backend started with `SEED_DEMO_DATA=true`)
- **Overview Analytics**: 4-emotion distribution (`anger`, `happiness`, `neutral`, `sadness`), EN/FR breakdown, daily trend, agent performance table, and CSV report export
- **Sessions & Timeline Detail**: Filterable call directory, per-window emotion probability chart, and QA review scoring/escalation
- **Live Supervisor Alert Center**: WebSocket (`/ws/alerts`) real-time escalation banner and acknowledgement workflow
- **Admin Panel**: Manage users/roles and configure emotion alert thresholds

## Quick Start

```bash
cd dashboard
npm install
npm run dev
```

Set `VITE_API_URL` if the FastAPI backend is not running at `http://localhost:8000`:

```bash
VITE_API_URL=http://localhost:8000 npm run dev
```
