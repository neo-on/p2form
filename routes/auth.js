const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const axios = require('axios');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');

const MIN_PASSWORD_LENGTH = 6;

/** Form fields can arrive as arrays, objects or not at all; only strings count. */
const text = value => (typeof value === 'string' ? value.trim() : '');
const secret = value => (typeof value === 'string' ? value : '');
const emailOf = value => text(value).toLowerCase();

/** Limits attempts per IP address and shows the same page again when they run out. */
function limitAttempts(view, max) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    handler: (req, res) => res.status(429).render(view, {
      error: 'Too many attempts. Please wait 15 minutes and try again.',
      email: emailOf(req.body.email)
    })
  });
}

// ---------------------------------------------------------------------------
// Password reset codes
// ---------------------------------------------------------------------------

/**
 * Codes live in memory: there is one process, and a restart only means asking for a new one.
 * Both caps are per account, because a 6-digit code can be guessed from many addresses.
 */
const CODE_LIFETIME_MS = 15 * 60 * 1000;
const MAX_WRONG_CODES = 5;
const MAX_CODES_PER_HOUR = 5;
const resetCodes = new Map(); // email -> { code, expiresAt, wrong, sentAt: [timestamps] }

function mayRequestCode(email) {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  for (const [key, entry] of resetCodes) {
    entry.sentAt = entry.sentAt.filter(t => t > hourAgo);
    if (!entry.sentAt.length) resetCodes.delete(key);
  }
  const entry = resetCodes.get(email);
  return !entry || entry.sentAt.length < MAX_CODES_PER_HOUR;
}

function storeCode(email, code) {
  const sentAt = resetCodes.get(email)?.sentAt || [];
  resetCodes.set(email, { code, expiresAt: Date.now() + CODE_LIFETIME_MS, wrong: 0, sentAt: [...sentAt, Date.now()] });
}

/** Compares a code. A correct one works once. */
function useCode(email, code) {
  const entry = resetCodes.get(email);
  if (!entry || !entry.code || entry.expiresAt < Date.now()) return 'expired';
  if (entry.code === code) {
    entry.code = null;
    return 'ok';
  }
  entry.wrong += 1;
  if (entry.wrong < MAX_WRONG_CODES) return 'wrong';
  entry.code = null;
  return 'expired';
}

/** Email through Brevo's HTTPS API: hosting providers often block SMTP ports. */
async function sendResetEmail(to, code) {
  await axios.post('https://api.brevo.com/v3/smtp/email', {
    sender: {
      name: process.env.BREVO_SENDER_NAME || 'P2 Form Admin',
      email: process.env.BREVO_SENDER_EMAIL
    },
    to: [{ email: to }],
    subject: 'Password Reset Verification Code',
    htmlContent: `<p>You requested a password reset.</p>
      <p>Your 6-digit Verification Code is: <strong>${code}</strong></p>
      <p>This code will expire in 15 minutes. If you did not request this, please ignore this email.</p>`
  }, {
    headers: { 'api-key': process.env.BREVO_API_KEY },
    timeout: 10000
  });
}

// ---------------------------------------------------------------------------
// Sign in, register, sign out
// ---------------------------------------------------------------------------

router.get('/login', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('login', { error: null });
});

router.post('/login', limitAttempts('login', 15), asyncHandler(async (req, res, next) => {
  const email = emailOf(req.body.email);
  const user = await User.findOne({ email }).select('email password isApproved');
  if (!user || !(await user.comparePassword(secret(req.body.password)))) {
    return res.status(401).render('login', { error: 'Invalid email or password', email });
  }
  if (!user.isApproved) return res.render('pending', { email: user.email });

  // A new session id at sign-in: one planted in the browser beforehand becomes worthless.
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.userId = user._id;
    // Saved before the redirect: a browser follows it at once, and would otherwise reach the
    // form before the session exists and be sent back here.
    req.session.save(saveErr => (saveErr ? next(saveErr) : res.redirect('/')));
  });
}));

router.get('/register', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('register', { error: null });
});

const ACCOUNT_FIELDS = [
  'approvalId', 'swsId', 'projectNumber', 'undertakingName', 'plantName', 'plantCode', 'state', 'capacity'
];

router.post('/register', limitAttempts('register', 10), asyncHandler(async (req, res) => {
  const email = emailOf(req.body.email);
  const password = secret(req.body.password);
  const account = Object.fromEntries(ACCOUNT_FIELDS.map(key => [key, text(req.body[key]).slice(0, 200)]));
  const refuse = error => res.status(400).render('register', { error, values: { ...account, email } });

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return refuse('Please enter a valid email address.');
  if (password.length < MIN_PASSWORD_LENGTH) {
    return refuse(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (ACCOUNT_FIELDS.some(key => !account[key])) {
    return refuse('Please fill in every field. NSWS needs all of the mill details.');
  }
  if (await User.exists({ email })) return refuse('Email already registered');

  try {
    await User.create({ ...account, email, password });
  } catch (err) {
    if (err.code === 11000) return refuse('Email already registered'); // double click
    throw err;
  }
  res.render('pending', { email });
}));

router.get('/logout', (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
});

// ---------------------------------------------------------------------------
// Forgotten password
// ---------------------------------------------------------------------------

router.get('/forgot-password', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('forgot-password', { error: null });
});

router.post('/forgot-password', limitAttempts('forgot-password', 10), asyncHandler(async (req, res) => {
  const email = emailOf(req.body.email);
  const refuse = (status, error) => res.status(status).render('forgot-password', { error, email });

  if (!email) return refuse(400, 'Please enter a valid email.');
  // Deliberately says so: only a few known mills use this app.
  if (!(await User.exists({ email }))) return refuse(404, 'No account found with that email address.');
  if (!mayRequestCode(email)) {
    return refuse(429, 'Too many codes were requested for this account. Please try again in an hour.');
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  if (process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL) {
    try {
      await sendResetEmail(email, code);
    } catch (err) {
      console.error('Brevo email error:', err.response?.data || err.message);
      return refuse(502, 'Failed to send verification email. Please try again.');
    }
  } else if (process.env.NODE_ENV === 'production') {
    console.error('Password reset is unavailable: BREVO_API_KEY or BREVO_SENDER_EMAIL is not set.');
    return refuse(503, 'Password reset by email is not set up. Please contact the administrator.');
  } else {
    console.log(`[DEVELOPMENT MODE] OTP for ${email} is ${code}`);
  }

  storeCode(email, code);
  res.redirect(`/reset-password?email=${encodeURIComponent(email)}`);
}));

router.get('/reset-password', (req, res) => {
  if (req.session.userId) return res.redirect('/');
  res.render('reset-password', { error: null, email: emailOf(req.query.email) });
});

router.post('/reset-password', limitAttempts('reset-password', 15), asyncHandler(async (req, res) => {
  const email = emailOf(req.body.email);
  const code = text(req.body.otp);
  const newPassword = secret(req.body.newPassword);
  const refuse = error => res.status(400).render('reset-password', { error, email });

  if (!email) return refuse('Missing email address.');
  if (!code) return refuse('Please enter the 6-digit OTP.');
  if (newPassword !== secret(req.body.confirmNewPassword)) return refuse('Passwords do not match.');
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return refuse(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const result = useCode(email, code);
  if (result === 'expired') return refuse('OTP is expired or invalid. Please request a new one.');
  if (result === 'wrong') return refuse('Incorrect OTP.');

  const user = await User.findOne({ email });
  if (!user) return refuse('User no longer exists.');
  user.password = newPassword; // hashed by the pre-save hook
  await user.save({ validateModifiedOnly: true }); // older accounts may lack a mill detail

  res.render('login', { error: null, success: 'Password has been safely reset! You may now log in.' });
}));

module.exports = router;
