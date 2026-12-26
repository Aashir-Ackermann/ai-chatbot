const express = require('express');
const Message = require('../models/Message');
const Session = require('../models/Session');
const auth = require('../middleware/auth');

const router = express.Router();

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

// PATCH /api/messages/:id/rating - Rate an AI message (1 to 5)
router.patch('/:id/rating', auth, async (req, res) => {
  try {
    if (!OBJECT_ID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid message ID' });
    }

    const body = req.body || {};
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res
        .status(400)
        .json({ error: 'Rating must be an integer between 1 and 5' });
    }

    const message = await Message.findById(req.params.id);
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (message.sender !== 'ai') {
      return res.status(400).json({ error: 'Only AI messages can be rated' });
    }

    // Verify the message belongs to a session owned by the logged-in user
    const session = await Session.findOne({
      _id: message.sessionId,
      userId: req.user.id,
    });
    if (!session) {
      return res
        .status(403)
        .json({ error: 'Not authorized to rate this message' });
    }

    message.rating = rating;
    await message.save();

    res.json(message);
  } catch (err) {
    console.error('Rate message error:', err);
    res.status(500).json({ error: 'Failed to save rating' });
  }
});

module.exports = router;