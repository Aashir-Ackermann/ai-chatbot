const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const User = require('./models/User');

const email = process.argv[2];

if (!email) {
  console.error('Usage: node makeAdmin.js <email>');
  process.exit(1);
}

if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is missing in backend/.env');
  process.exit(1);
}

const run = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, { family: 4 });
    console.log('MongoDB connected');

    const user = await User.findOneAndUpdate(
      { email: email.toLowerCase().trim() },
      { $set: { role: 'admin' } },
      { returnDocument: 'after' }
    ).select('-passwordHash');

    if (!user) {
      console.error(`No user found with email: ${email}`);
      process.exitCode = 1;
    } else {
      console.log(`Promoted ${user.email} to role: ${user.role}`);
    }
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});