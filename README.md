# AI Chatbot (Full-Stack Monorepo)

A full-stack AI chatbot application built with **Next.js**, **Express.js**, **MongoDB Atlas**, and the **Google Gemini API** (`gemini-3.5-flash-lite`).

## Features

- **Live Streaming AI Replies (SSE):** Streams Gemini responses token-by-token via Server-Sent Events (`POST /api/chat/stream`) with a **Stop** button and verified post-Stop DB sync.
- **Message Actions:** One-click **Copy** on any message, inline **Edit & Resend** on user prompts (`POST /api/chat/edit`), and **Regenerate** on AI replies (`POST /api/chat/regenerate`), with non-destructive rollback on early abort or failure.
- **JWT Authentication:** Register, login, and protected routes with `bcryptjs` password hashing and 7-day JWT tokens.
- **Persistent Chat Sessions:** Create, pin/unpin, rename, search, filter by category, switch active category live in the header, and delete chat sessions stored in MongoDB.
- **Category-Aware Personas & Custom Instructions:** Switch between `casual`, `professional`, and `creative` modes plus optional global user custom instructions (up to 1,000 characters) injected into Gemini `systemInstruction`.
- **Starter Prompts & Auto-Growing Input:** Category-tailored starter prompt chips on empty sessions and a multi-line input that expands automatically.
- **Recent Context Window:** Sends the most recent 20 messages from the active session for coherent follow-ups.
- **Auto-Titling:** Automatically renames new chats from the first message after a successful AI reply.
- **Markdown & Code Rendering:** Renders headings, lists, links, tables, and copyable code blocks via `react-markdown` and `remark-gfm`.
- **User Preferences & Ratings:** Customizable assistant name, custom instructions, dark/light theme toggle, and 1–5 star AI message ratings saved to MongoDB.
- **Markdown Export:** Download any conversation as a `.md` file straight from the chat header.
- **Admin Dashboard:** Role-protected `/admin` view displaying platform totals, average AI rating, and per-user activity.
- **Production Hardening:** Env-driven CORS allowlist, security headers, rate limiting (general, auth, and per-user chat), input validation, health check with DB status, and graceful shutdown.

## Tech Stack

- **Frontend:** Next.js (App Router), React, Tailwind CSS, `react-markdown`, `remark-gfm`
- **Backend:** Node.js, Express.js, Mongoose, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`
- **Database:** MongoDB Atlas
- **AI Provider:** Google Gemini REST API (`gemini-3.5-flash-lite`)
- **Deployment:** Render (backend) and Vercel (frontend)

## API Endpoints

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server & database health status |
| `POST` | `/api/auth/register` | Public (rate-limited) | Create a new user account |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate and receive a JWT |
| `GET` | `/api/auth/me` | JWT | Get the current authenticated user |
| `GET` | `/api/sessions` | JWT | List the user's chat sessions (pinned first) |
| `POST` | `/api/sessions` | JWT | Create a new chat session |
| `PATCH` | `/api/sessions/:id` | JWT | Rename, change category, or pin/unpin a session |
| `GET` | `/api/sessions/:id/messages` | JWT | Fetch messages for a session |
| `DELETE` | `/api/sessions/:id` | JWT | Delete a session and its messages |
| `POST` | `/api/chat` | JWT (rate-limited) | Send a prompt and return the complete AI reply |
| `POST` | `/api/chat/stream` | JWT (rate-limited) | Send a prompt and stream the AI reply via SSE |
| `POST` | `/api/chat/regenerate` | JWT (rate-limited) | Regenerate an AI reply via SSE (trims later turns) |
| `POST` | `/api/chat/edit` | JWT (rate-limited) | Edit a user prompt, trim later turns, and stream a new reply |
| `PATCH` | `/api/users/preferences` | JWT | Update `theme`, `botName`, and `customInstructions` |
| `PATCH` | `/api/messages/:id/rating` | JWT | Rate an AI reply from 1 to 5 |
| `GET` | `/api/admin/stats` | JWT + Admin | Platform-wide totals and average rating |
| `GET` | `/api/admin/users` | JWT + Admin | All users with session/message counts |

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