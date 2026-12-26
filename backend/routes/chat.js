const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const MAX_CONTENT_LENGTH = 8000;

const CATEGORY_PROMPTS = {
  casual:
    'You are a friendly, conversational AI assistant. Keep explanations clear, approachable, and easy to follow.',
  professional:
    'You are a concise, precise professional assistant. Use structured formatting, clear headings or bullet points, and a formal tone.',
  creative:
    'You are an imaginative, expressive creative collaborator. Offer original ideas, vivid language, and multiple creative angles.',
};

const chatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  keyPrefix: 'chat',
  keyGenerator: (req) => req.user?.id || req.ip || 'unknown',
  message:
    'You are sending messages too quickly. Please wait a minute and try again.',
});

// POST /api/chat - Send a message, get AI reply, save both
router.post('/', auth, chatLimiter, async (req, res) => {
  try {
    const { sessionId, content } = req.body || {};

    if (typeof sessionId !== 'string' || !OBJECT_ID_REGEX.test(sessionId)) {
      return res.status(400).json({ error: 'Valid sessionId is required' });
    }

    const trimmedContent = typeof content === 'string' ? content.trim() : '';
    if (!trimmedContent) {
      return res.status(400).json({ error: 'Message content is required' });
    }

    if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      return res.status(400).json({
        error: `Message must be ${MAX_CONTENT_LENGTH} characters or fewer`,
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(503)
        .json({ error: 'AI service is not configured on the server' });
    }

    // 1. Verify the session belongs to the logged-in user
    const session = await Session.findOne({
      _id: sessionId,
      userId: req.user.id,
    });
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    // 2. Save the user's message
    const userMessage = await Message.create({
      sessionId: session._id,
      sender: 'user',
      content: trimmedContent,
    });

    // 3. Load the MOST RECENT 20 messages, then reverse into chronological order
    const recentHistory = await Message.find({ sessionId: session._id })
      .sort({ createdAt: -1, _id: -1 })
      .limit(20);
    const history = recentHistory.reverse();

    const contents = history.map((msg) => ({
      role: msg.sender === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    }));

    const systemPrompt =
      CATEGORY_PROMPTS[session.category] || CATEGORY_PROMPTS.casual;

    // 4. Call the Gemini API with category-based systemInstruction
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`;

    let aiResponse;
    try {
      aiResponse = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents,
        }),
      });
    } catch (fetchErr) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      console.error('Gemini network error:', fetchErr.message);
      return res.status(502).json({
        error: 'Unable to reach AI provider. Please try again.',
      });
    }

    const data = await aiResponse.json().catch(() => ({}));
    if (!aiResponse.ok) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      console.error('Gemini API error:', data);
      return res.status(502).json({
        error: data.error?.message || 'AI provider returned an error',
      });
    }

    const aiText =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      'Sorry, I could not generate a response.';

    // 5. Auto-title the session only after a successful AI reply
    if (session.title === 'New Chat') {
      session.title =
        trimmedContent.length > 40
          ? `${trimmedContent.slice(0, 40)}...`
          : trimmedContent;
    }

    // 6. Save the AI's reply
    const aiMessage = await Message.create({
      sessionId: session._id,
      sender: 'ai',
      content: aiText,
    });

    // 7. Save updated title & timestamp
    session.updatedAt = new Date();
    await session.save();

    res.status(201).json({
      userMessage,
      aiMessage,
      sessionTitle: session.title,
    });
  } catch (err) {
    console.error('Chat route error:', err);
    res.status(500).json({ error: 'Failed to process chat message' });
  }
});

module.exports = router;