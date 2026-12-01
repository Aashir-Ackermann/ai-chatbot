const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    preferences: {
      theme: { type: String, default: 'light' },
      botName: { type: String, default: 'AI Assistant' },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);