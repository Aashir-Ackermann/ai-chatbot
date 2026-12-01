const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, default: 'New Chat' },
    category: {
      type: String,
      enum: ['casual', 'professional', 'creative'],
      default: 'casual',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Session', sessionSchema);