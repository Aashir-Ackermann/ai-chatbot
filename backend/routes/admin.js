const express = require('express');
const User = require('../models/User');
const Session = require('../models/Session');
const Message = require('../models/Message');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');

const router = express.Router();

// Protect every route in this file with JWT auth + admin role check
router.use(auth, admin);

// GET /api/admin/stats - Platform-wide totals and average AI rating
router.get('/stats', async (req, res) => {
  try {
    const [totalUsers, totalSessions, totalMessages, ratingAgg] =
      await Promise.all([
        User.countDocuments(),
        Session.countDocuments(),
        Message.countDocuments(),
        Message.aggregate([
          { $match: { sender: 'ai', rating: { $ne: null } } },
          {
            $group: {
              _id: null,
              avgRating: { $avg: '$rating' },
              ratedCount: { $sum: 1 },
            },
          },
        ]),
      ]);

    const avgRating =
      ratingAgg.length > 0 ? Number(ratingAgg[0].avgRating.toFixed(2)) : null;
    const ratedCount = ratingAgg.length > 0 ? ratingAgg[0].ratedCount : 0;

    res.json({
      totalUsers,
      totalSessions,
      totalMessages,
      avgRating,
      ratedCount,
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ error: 'Failed to fetch admin stats' });
  }
});

// GET /api/admin/users - List all users with session and message counts
router.get('/users', async (req, res) => {
  try {
    const users = await User.find()
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .lean();

    const sessions = await Session.find().select('_id userId').lean();

    const sessionsByUser = {};
    for (const s of sessions) {
      const uid = String(s.userId);
      if (!sessionsByUser[uid]) sessionsByUser[uid] = [];
      sessionsByUser[uid].push(s._id);
    }

    const enrichedUsers = await Promise.all(
      users.map(async (u) => {
        const userSessionIds = sessionsByUser[String(u._id)] || [];
        const messageCount =
          userSessionIds.length > 0
            ? await Message.countDocuments({
                sessionId: { $in: userSessionIds },
              })
            : 0;

        return {
          _id: u._id,
          name: u.name,
          email: u.email,
          role: u.role,
          sessionCount: userSessionIds.length,
          messageCount,
          createdAt: u.createdAt,
        };
      })
    );

    res.json(enrichedUsers);
  } catch (err) {
    console.error('Admin users error:', err);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

module.exports = router;
