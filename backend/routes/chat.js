const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');

const router = express.Router();

// POST /api/chat - Send a message, get AI reply, save both
router.post('/', auth, async (req, res) => {
  try {
    const { sessionId, content } = req.body;
    if (!sessionId || !content || !content.trim()) {
      return res.status(400).json({ error: 'sessionId and content are required' });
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
      content: content.trim(),
    });

    // 3. Load the last 20 messages for conversation context
    const history = await Message.find({ sessionId: session._id })
      .sort({ createdAt: 1 })
      .limit(20);

    const contents = history.map((msg) => ({
      role: msg.sender === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    }));

    // 4. Call the Gemini API
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`;

    const aiResponse = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents }),
    });

    const data = await aiResponse.json();
    if (!aiResponse.ok) {
      console.error('Gemini API error:', data);
      return res.status(502).json({
        error: data.error?.message || 'AI provider returned an error',
      });
    }

    const aiText =
      data.candidates?.[0]?.content?.parts?.[0]?.text ||
      'Sorry, I could not generate a response.';

    // 5. Save the AI's reply
    const aiMessage = await Message.create({
      sessionId: session._id,
      sender: 'ai',
      content: aiText,
    });

    // 6. Update the session's updatedAt timestamp
    session.updatedAt = new Date();
    await session.save();

    res.status(201).json({
      userMessage,
      aiMessage,
    });
  } catch (err) {
    console.error('Chat route error:', err);
    res.status(500).json({ error: 'Failed to process chat message' });
  }
});

module.exports = router;