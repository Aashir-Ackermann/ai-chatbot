const express = require('express');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();

const VALID_THEMES = ['light', 'dark'];
const MAX_CUSTOM_INSTRUCTIONS = 1000;

// PATCH /api/users/preferences - Update theme, botName, and customInstructions
router.patch('/preferences', auth, async (req, res) => {
  try {
    const { theme, botName, customInstructions } = req.body || {};
    const updates = {};

    if (VALID_THEMES.includes(theme)) {
      updates['preferences.theme'] = theme;
    }

    if (typeof botName === 'string' && botName.trim()) {
      updates['preferences.botName'] = botName.trim().slice(0, 40);
    }

    if (typeof customInstructions === 'string') {
      const cleanedInstructions = customInstructions.trim();
      if (cleanedInstructions.length > MAX_CUSTOM_INSTRUCTIONS) {
        return res.status(400).json({
          error: `Custom instructions must be ${MAX_CUSTOM_INSTRUCTIONS} characters or fewer`,
        });
      }
      updates['preferences.customInstructions'] = cleanedInstructions;
    }

    if (Object.keys(updates).length === 0) {
      return res
        .status(400)
        .json({ error: 'No valid preference fields provided' });
    }

    const user = await User.findByIdAndUpdate(
      req.user.id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true }
    ).select('-passwordHash');

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (err) {
    console.error('Update preferences error:', err);
    res.status(500).json({ error: 'Failed to update preferences' });
  }
});

module.exports = router;