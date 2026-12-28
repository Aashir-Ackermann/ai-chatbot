const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');

const router = express.Router();
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const VALID_CATEGORIES = ['casual', 'professional', 'creative'];

// GET /api/sessions - Fetch all chat sessions for the logged-in user (pinned first)
router.get('/', auth, async (req, res) => {
  try {
    const sessions = await Session.find({ userId: req.user.id }).sort({
      isPinned: -1,
      updatedAt: -1,
    });

    // Ensure pre-Day-14 docs (missing isPinned in MongoDB, hydrated as false) sort accurately by updatedAt
    sessions.sort((a, b) => {
      const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
      if (pinDiff !== 0) return pinDiff;
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return timeB - timeA;
    });

    res.json(sessions);
  } catch (err) {
    console.error('Fetch sessions error:', err);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

// POST /api/sessions - Start a new chat session
router.post('/', auth, async (req, res) => {
  try {
    const { title, category } = req.body || {};
    const cleanTitle =
      typeof title === 'string' && title.trim()
        ? title.trim().slice(0, 100)
        : 'New Chat';
    const cleanCategory = VALID_CATEGORIES.includes(category)
      ? category
      : 'casual';

    const session = await Session.create({
      userId: req.user.id,
      title: cleanTitle,
      category: cleanCategory,
      isPinned: false,
    });
    res.status(201).json(session);
  } catch (err) {
    console.error('Create session error:', err);
    res.status(500).json({ error: 'Failed to create session' });
  }
});

// PATCH /api/sessions/:id - Rename, change category, or pin/unpin a session
router.patch('/:id', auth, async (req, res) => {
  try {
    if (!OBJECT_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

    const { title, category, isPinned } = req.body || {};
    const updates = {};

    if (typeof title === 'string' && title.trim()) {
      updates.title = title.trim().slice(0, 100);
    }

    if (VALID_CATEGORIES.includes(category)) {
      updates.category = category;
    }

    if (typeof isPinned === 'boolean') {
      updates.isPinned = isPinned;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid fields to update' });
    }

    const session = await Session.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { $set: updates },
      { returnDocument: 'after', runValidators: true, timestamps: false }
    );

    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    res.json(session);
  } catch (err) {
    console.error('Update session error:', err);
    res.status(500).json({ error: 'Failed to update session' });
  }
});

// GET /api/sessions/:id/messages - Fetch message history for one session
router.get('/:id/messages', auth, async (req, res) => {
  try {
    if (!OBJECT_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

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
    console.error('Fetch messages error:', err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// DELETE /api/sessions/:id - Delete a session and all its messages
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!OBJECT_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid session ID' });
    }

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
    console.error('Delete session error:', err);
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

module.exports = router;