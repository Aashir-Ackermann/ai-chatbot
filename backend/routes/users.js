const express = require('express');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();

// PATCH /api/users/preferences - Update theme and botName
router.patch('/preferences', auth, async (req, res) => {
  try {
    const { theme, botName } = req.body;
    const updates = {};

    if (['light', 'dark'].includes(theme)) {
      updates['preferences.theme'] = theme;
    }

    if (typeof botName === 'string' && botName.trim()) {
      updates['preferences.botName'] = botName.trim().slice(0, 40);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'No valid preference fields provided' });
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: updates },
      { new: true }
    ).select('-passwordHash');

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update preferences' });
  }
});

module.exports = router;