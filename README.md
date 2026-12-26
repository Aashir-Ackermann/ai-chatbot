# AI Chatbot (Full-Stack Monorepo)

A full-stack AI chatbot application built with **Next.js**, **Express.js**, **MongoDB Atlas**, and the **Google Gemini API** (`gemini-3.5-flash-lite`).

## Features

- **JWT Authentication:** Register, login, and protected routes with `bcryptjs` password hashing and 7-day JWT tokens.
- **Persistent Chat Sessions:** Create, rename, search, filter by category, switch between, and delete chat sessions stored in MongoDB.
- **Category-Aware AI Personas:** Switch between `casual`, `professional`, and `creative` modes powered by Gemini `systemInstruction`.
- **Recent Context Window:** Sends the most recent 20 messages from the active session for coherent follow-ups.
- **Auto-Titling:** Automatically renames new chats from the first message after a successful AI reply.
- **Markdown & Code Rendering:** Renders headings, lists, links, tables, and copyable code blocks via `react-markdown` and `remark-gfm`.
- **User Preferences & Ratings:** Customizable assistant name, dark/light theme toggle, and 1–5 star AI message ratings saved to MongoDB.
- **Markdown Export:** Download any conversation as a `.md` file straight from the chat header.
- **Admin Dashboard:** Role-protected `/admin` view displaying platform totals, average AI rating, and per-user activity.
- **Production Hardening:** Env-driven CORS allowlist, security headers, rate limiting (general, auth, and per-user chat), input validation, health check with DB status, and graceful shutdown.

## Tech Stack

- **Frontend:** Next.js (App Router), React, Tailwind CSS, `react-markdown`, `remark-gfm`
- **Backend:** Node.js, Express.js, Mongoose, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`
- **Database:** MongoDB Atlas
- **AI Provider:** Google Gemini REST API (`gemini-3.5-flash-lite`)
- **Deployment:** Render (backend) and Vercel (frontend)

## Project Structure

```text
ai-chatbot/
├── .gitignore
├── ARCHITECTURE.md
├── README.md
├── backend/
│   ├── .env.example
│   ├── index.js
│   ├── makeAdmin.js
│   ├── package.json
│   ├── middleware/
│   │   ├── admin.js
│   │   ├── auth.js
│   │   └── rateLimit.js
│   ├── models/
│   │   ├── Message.js
│   │   ├── Session.js
│   │   └── User.js
│   └── routes/
│       ├── admin.js
│       ├── auth.js
│       ├── chat.js
│       ├── messages.js
│       ├── sessions.js
│       └── users.js
└── frontend/
    ├── .env.example
    └── src/
        ├── app/
        │   ├── admin/page.js
        │   ├── chat/page.js
        │   ├── login/page.js
        │   ├── page.js
        │   └── register/page.js
        ├── components/
        │   ├── MessageBubble.js
        │   └── SettingsModal.js
        └── lib/
            └── api.js
```

## API Endpoints

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server & database health status |
| `POST` | `/api/auth/register` | Public (rate-limited) | Create a new user account |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate and receive a JWT |
| `GET` | `/api/auth/me` | JWT | Get the current authenticated user |
| `GET` | `/api/sessions` | JWT | List the user's chat sessions |
| `POST` | `/api/sessions` | JWT | Create a new chat session |
| `PATCH` | `/api/sessions/:id` | JWT | Rename a session or update its category |
| `GET` | `/api/sessions/:id/messages` | JWT | Fetch messages for a session |
| `DELETE` | `/api/sessions/:id` | JWT | Delete a session and its messages |
| `POST` | `/api/chat` | JWT (rate-limited) | Send a prompt and save both messages |
| `PATCH` | `/api/users/preferences` | JWT | Update `theme` and `botName` |
| `PATCH` | `/api/messages/:id/rating` | JWT | Rate an AI reply from 1 to 5 |
| `GET` | `/api/admin/stats` | JWT + Admin | Platform-wide totals and average rating |
| `GET` | `/api/admin/users` | JWT + Admin | All users with session/message counts |

## Environment Variables

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and fill in your values:

| Variable | Description |
| :--- | :--- |
| `PORT` | Local server port (defaults to `5001` locally; cloud hosts inject their own) |
| `MONGO_URI` | MongoDB Atlas connection string |
| `JWT_SECRET` | Secret key used to sign JWTs (generate a 64-byte hex string for production) |
| `GEMINI_API_KEY` | Google Gemini API key from Google AI Studio |
| `FRONTEND_URL` | Comma-separated allowed CORS origins (no trailing slash) |
| `NODE_ENV` | `development` locally, `production` when deployed |

### Frontend (`frontend/.env.local`)

Copy `frontend/.env.example` to `frontend/.env.local`:

| Variable | Description |
| :--- | :--- |
| `NEXT_PUBLIC_API_URL` | Backend base URL (e.g., `http://127.0.0.1:5001` locally; no trailing slash or `/api`) |

## Local Setup (PowerShell)

1. **Install dependencies:**
   ```powershell
   cd backend
   npm install
   cd ..\frontend
   npm install
   cd ..
   ```

2. **Create environment files:**
   Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env.local`, then fill in your credentials.

3. **Run the backend (Terminal 1):**
   ```powershell
   cd backend
   npm run dev
   ```

4. **Run the frontend (Terminal 2):**
   ```powershell
   cd frontend
   npm run dev
   ```

5. **Open the app:** Visit `http://localhost:3000`.

## Promoting an Admin User

New registrations default to `role: "user"`. Promote an existing account from `backend/`:

```powershell
cd backend
node makeAdmin.js you@example.com
```

Log out and log back in afterward so your browser receives a fresh JWT containing `role: "admin"`.

## Deployment Overview

1. **MongoDB Atlas:** Allow network access from cloud host IPs (`0.0.0.0/0` under Network Access) and protect the cluster with a strong database user password.
2. **Backend (Render):** Create a Web Service with Root Directory `backend`, Build Command `npm install`, Start Command `npm start`, and set `MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `FRONTEND_URL`, and `NODE_ENV=production`.
3. **Frontend (Vercel):** Import the repo with Root Directory `frontend`, Framework Preset `Next.js`, and set `NEXT_PUBLIC_API_URL` to your deployed backend URL.
4. **Update CORS:** Set Render's `FRONTEND_URL` to your exact Vercel URL and redeploy.