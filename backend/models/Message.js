const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', required: true },
    sender: { type: String, enum: ['user', 'ai'], required: true },
    content: { type: String, required: true },
    rating: { type: Number, min: 1, max: 5, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Message', messageSchema);