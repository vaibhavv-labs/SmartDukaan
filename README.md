# SmartDukaan

SmartDukaan is a college-project retail management system for Kirana stores. It supports billing, inventory, customer Khata, supplier purchases, expenses, sales insights, Hindi/Hinglish/Marathi voice input, product QR/barcode entry, and AI-assisted bill and handwritten-Khata scanning.

## Main features

- Product inventory, low-stock tracking, expiry support, and QR/barcode linking
- Manual and voice-assisted billing with cash, UPI, Udhaar, and split payments
- Customer Khata ledger, reminders, payments, and credit limits
- Supplier management, purchases, expenses, returns, and profit/loss reporting
- Sales trends and demand insights
- Gemini-powered supplier-bill and handwritten-Khata image extraction, with a review step before data is saved
- JSON backup and restore
- College-demo screens for GST, payment, messaging, cloud sync, and bank reconciliation workflows

The GST, WhatsApp/SMS, live payment confirmation, bank connection, and cloud-sync screens are clearly marked as demo workflows. They need real provider accounts and credentials before they can be used in a production shop.

## Technology

- Frontend: React 19, Vite, Tailwind CSS
- Backend: FastAPI, SQLAlchemy, JWT authentication
- Database: SQLite locally and in the free hosted college demo
- AI scanning: Gemini API or an optional local Ollama vision model

## Run locally

Requirements: Node.js 18 or newer and Python 3.10 or newer.

### Backend

```powershell
cd server
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Configure `server/.env` before using cloud AI scanning. The most important local settings are:

```env
AI_PROVIDER=gemini
GEMINI_API_KEY=your_key
ALLOW_DEMO_AUTH=true
```

The API health endpoint is `http://127.0.0.1:8000/api/v1/health` and Swagger documentation is at `http://127.0.0.1:8000/docs`.

### Frontend

```powershell
cd client
npm install
Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:5173`. Leave `VITE_API_URL` blank locally so Vite proxies API calls to FastAPI.

## Deploy the full app

The frontend deploys on Vercel. The FastAPI backend runs as a separate free Render web service for the college demo. Vercel static hosting alone cannot run the API or store its database.

### 1. Push this repository to GitHub

```powershell
git push origin main
```

### 2. Deploy the API from Render

1. In Render, select **New** then **Blueprint** and choose this GitHub repository.
2. Render reads `render.yaml` and creates only `smartdukaan-api` on its free web-service plan. It does not request a paid disk or another database.
3. In the service Environment settings, add values for:
   - `CORS_ORIGINS` after the Vercel frontend URL is known, for example `https://smartdukaan.vercel.app`
   - `GEMINI_API_KEY` if AI scans or Gemini voice processing are required
   - `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_EMAIL`, and `INITIAL_ADMIN_PASSWORD` if the platform admin screen is required
4. Copy the deployed API URL, such as `https://smartdukaan-api.onrender.com`.

Never commit real keys, passwords, or `.env` files.

### 3. Deploy the frontend on Vercel

1. In Vercel, choose **Add New Project** and import this GitHub repository.
2. Set **Root Directory** to `client`.
3. Vercel automatically uses `npm run build` and publishes `dist`.
4. Add the environment variable below, replacing the example with the real Render URL:

```env
VITE_API_URL=https://smartdukaan-api.onrender.com/api/v1
```

5. Deploy. The included `client/vercel.json` rewrites direct URLs such as `/inventory` or `/khata` to the React app.
6. Copy the Vercel URL and return to Render to set `CORS_ORIGINS` to that exact URL. Redeploy the API once.

## Production checklist

- Set `APP_ENV=production`, `DEBUG=false`, and `ALLOW_DEMO_AUTH=false` on the backend.
- Use a long unique `JWT_SECRET_KEY`. The Render blueprint generates one automatically.
- Leave `SMS_OTP_PROVIDER` blank until a real supported SMS provider is configured. `console` is only allowed for local development.
- Set `VITE_DEMO_BYPASS=false` on Vercel.
- Set exactly the production Vercel domain in `CORS_ORIGINS`. Do not use `*` with credentialed requests.
- Confirm login, product creation, billing, Khata entry, image scan, backup, and restore after deployment.
- A free Render web service has temporary storage. It can reset SQLite data after a restart, redeploy, or inactivity. Use managed Postgres before a long-term deployment.
- Use clear, well-lit full-page images for handwritten-Khata scanning. The app shows a review screen before saving scanned entries.

## Verification commands

```powershell
# Backend functional checks
cd server
.\.venv\Scripts\python.exe -m unittest tests.test_api_smoke

# Frontend lint and production build
cd ..\client
npm run lint
npm run build
```

## Important project limitation

This repository is suitable for a college demonstration. A commercial deployment should use a paid managed PostgreSQL database, add a proper migration system, configure real provider accounts, add monitoring/backups, and complete a security review.
