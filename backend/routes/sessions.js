const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');

const router = express.Router();

// GET /api/sessions - Fetch all chat sessions for the logged-in user
router.get('/', auth, async (req, res) => {
  try {
    const sessions = await Session.find({ userId: req.user.id }).sort({
      updatedAt: -1,
    });
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

// POST /api/sessions - Start a new chat session
router.post('/', auth, async (req, res) => {
  try {
    const { title, category } = req.body;
    const session = await Session.create({
      userId: req.user.id,
      title: title || 'New Chat',
      category: category || 'casual',
    });
    res.status(201).json(session);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create session' });
  }
});

// GET /api/sessions/:id/messages - Fetch message history for one session
router.get('/:id/messages', auth, async (req, res) => {
  try {
    const session = await Session.findOne({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const messages = await Message.find({ sessionId: session._id }).sort({
      createdAt: 1,
    });
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// DELETE /api/sessions/:id - Delete a session and all its messages
router.delete('/:id', auth, async (req, res) => {
  try {
    const session = await Session.findOneAndDelete({
      _id: req.params.id,
      userId: req.user.id,
    });
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    await Message.deleteMany({ sessionId: session._id });
    res.json({ message: 'Session and messages deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

module.exports = router;