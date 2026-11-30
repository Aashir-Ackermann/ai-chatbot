# Database Collections (MongoDB)

| Collection | Fields | Purpose |
|---|---|---|
| users | _id, name, email (unique), passwordHash, role ("user" \| "admin", default "user"), preferences (theme, botName), createdAt | Stores accounts, roles, and Day 9 personalization |
| sessions | _id, userId (ref: users), title, category (casual, professional, creative), createdAt, updatedAt | Groups messages into separate chat threads |
| messages | _id, sessionId (ref: sessions), sender ("user" \| "ai"), content, rating (1–5 or null), createdAt | Stores individual prompts, AI replies, and ratings |

# API Routes (Express + JWT Auth)

| Method | Endpoint | Auth Required | Purpose |
|---|---|---|---|
| POST | /api/auth/register | No | Create user, hash password, return JWT |
| POST | /api/auth/login | No | Verify credentials, return JWT |
| GET | /api/auth/me | Yes (JWT) | Return logged-in user profile |
| GET | /api/sessions | Yes (JWT) | Fetch all past chat sessions for the user |
| POST | /api/sessions | Yes (JWT) | Start a new chat session |
| DELETE | /api/sessions/:id | Yes (JWT) | Delete a chat session and its messages |
| GET | /api/sessions/:id/messages | Yes (JWT) | Fetch message history for one session |
| POST | /api/chat | Yes (JWT) | Send user message, call AI API, save both messages, return AI reply |
| PATCH | /api/users/preferences | Yes (JWT) | Update theme and botName (Day 9) |
| PATCH | /api/messages/:id/rating | Yes (JWT) | Submit 1–5 rating for an AI message (Day 9) |
| GET | /api/admin/stats | Yes (JWT + admin role) | Fetch total users, messages, avg ratings (Day 11) |
| GET | /api/admin/users | Yes (JWT + admin role) | List users and activity for admin panel (Day 11) |