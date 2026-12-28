const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    preferences: {
      theme: {
        type: String,
        enum: ['light', 'dark'],
        default: 'dark',
      },
      botName: {
        type: String,
        default: 'AI Assistant',
        trim: true,
      },
      customInstructions: {
        type: String,
        default: '',
        maxlength: 1000,
        trim: true,
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);