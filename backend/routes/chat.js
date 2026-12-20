const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');

const router = express.Router();

const CATEGORY_PROMPTS = {
  casual:
    'You are a friendly, conversational AI assistant. Keep explanations clear, approachable, and easy to follow.',
  professional:
    'You are a concise, precise professional assistant. Use structured formatting, clear headings or bullet points, and a formal tone.',
  creative:
    'You are an imaginative, expressive creative collaborator. Offer original ideas, vivid language, and multiple creative angles.',
};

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

    const trimmedContent = content.trim();

    // 2. Save the user's message
    const userMessage = await Message.create({
      sessionId: session._id,
      sender: 'user',
      content: trimmedContent,
    });

    // 3. Auto-title the session if it still has the default title
    if (session.title === 'New Chat') {
      session.title =
        trimmedContent.length > 40
          ? `${trimmedContent.slice(0, 40)}...`
          : trimmedContent;
    }

    // 4. Load the last 20 messages for conversation context
    const history = await Message.find({ sessionId: session._id })
      .sort({ createdAt: 1 })
      .limit(20);

    const contents = history.map((msg) => ({
      role: msg.sender === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    }));

    const systemPrompt =
      CATEGORY_PROMPTS[session.category] || CATEGORY_PROMPTS.casual;

    // 5. Call the Gemini API with category-based systemInstruction
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`;

    const aiResponse = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents,
      }),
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