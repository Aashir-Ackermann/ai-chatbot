const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
const User = require('../models/User');
const auth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const MAX_CONTENT_LENGTH = 8000;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';

const CATEGORY_PROMPTS = {
  casual:
    'You are a friendly, conversational AI assistant. Keep explanations clear, approachable, and easy to follow.',
  professional:
    'You are a concise, precise professional assistant. Use structured formatting, clear headings or bullet points, and a formal tone.',
  creative:
    'You are an imaginative, expressive creative collaborator. Offer original ideas, vivid language, and multiple creative angles.',
};

const chatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  keyPrefix: 'chat',
  keyGenerator: (req) => req.user?.id || req.ip || 'unknown',
  message:
    'You are sending messages too quickly. Please wait a minute and try again.',
});

async function validateAndLoadSession(req, res) {
  const { sessionId, content } = req.body || {};

  if (typeof sessionId !== 'string' || !OBJECT_ID_REGEX.test(sessionId)) {
    res.status(400).json({ error: 'Valid sessionId is required' });
    return null;
  }

  const trimmedContent = typeof content === 'string' ? content.trim() : '';
  if (!trimmedContent) {
    res.status(400).json({ error: 'Message content is required' });
    return null;
  }

  if (trimmedContent.length > MAX_CONTENT_LENGTH) {
    res.status(400).json({
      error: `Message must be ${MAX_CONTENT_LENGTH} characters or fewer`,
    });
    return null;
  }

  if (!process.env.GEMINI_API_KEY) {
    res
      .status(503)
      .json({ error: 'AI service is not configured on the server' });
    return null;
  }

  const session = await Session.findOne({
    _id: sessionId,
    userId: req.user.id,
  });
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return null;
  }

  return { session, trimmedContent };
}

async function loadUserCustomInstructions(userId) {
  const userDoc = await User.findById(userId)
    .select('preferences.customInstructions')
    .lean();
  const raw = userDoc?.preferences?.customInstructions;
  return typeof raw === 'string' ? raw.trim() : '';
}

function buildSystemPrompt(category, customInstructions) {
  const basePrompt = CATEGORY_PROMPTS[category] || CATEGORY_PROMPTS.casual;
  if (!customInstructions) {
    return basePrompt;
  }
  return `${basePrompt}\n\nUser custom instructions:\n${customInstructions}`;
}

async function buildRecentContents(sessionId, limit = 20) {
  const recentHistory = await Message.find({ sessionId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit);
  const history = recentHistory.reverse();

  return history.map((msg) => ({
    role: msg.sender === 'user' ? 'user' : 'model',
    parts: [{ text: msg.content }],
  }));
}

async function buildContentsBeforeMessage(sessionId, targetMsg, limit = 20) {
  const recentHistory = await Message.find({
    sessionId,
    $or: [
      { createdAt: { $lt: targetMsg.createdAt } },
      { createdAt: targetMsg.createdAt, _id: { $lt: targetMsg._id } },
    ],
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit);

  return recentHistory.reverse().map((msg) => ({
    role: msg.sender === 'user' ? 'user' : 'model',
    parts: [{ text: msg.content }],
  }));
}

function applyAutoTitle(session, trimmedContent) {
  if (session.title === 'New Chat') {
    session.title =
      trimmedContent.length > 40
        ? `${trimmedContent.slice(0, 40)}...`
        : trimmedContent;
  }
}

function extractTextFromCandidate(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
}

function startSseHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

function createSseSender(res, isClientAborted) {
  return (event, payload) => {
    if (isClientAborted() || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };
}

async function readGeminiStream(aiResponse, { isClientAborted, onChunk }) {
  const reader = aiResponse.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const processBlock = (rawBlock) => {
    const lines = rawBlock.split(/\r?\n/);
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;

    const dataStr = dataLines.join('\n').trim();
    if (!dataStr || dataStr === '[DONE]') return;

    let payload;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      return;
    }

    if (payload.error) {
      throw new Error(payload.error.message || 'AI stream returned an error');
    }

    const chunkText = extractTextFromCandidate(payload);
    if (chunkText) {
      onChunk(chunkText);
    }
  };

  try {
    while (!isClientAborted()) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        if (block.trim()) {
          processBlock(block);
        }
      }
    }

    if (!isClientAborted()) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        processBlock(buffer);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released after abort
    }
  }
}

// POST /api/chat - Non-streaming reply
router.post('/', auth, chatLimiter, async (req, res) => {
  try {
    const context = await validateAndLoadSession(req, res);
    if (!context) return;
    const { session, trimmedContent } = context;

    const userMessage = await Message.create({
      sessionId: session._id,
      sender: 'user',
      content: trimmedContent,
    });

    const [contents, customInstructions] = await Promise.all([
      buildRecentContents(session._id, 20),
      loadUserCustomInstructions(req.user.id),
    ]);
    const systemPrompt = buildSystemPrompt(
      session.category,
      customInstructions
    );

    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${process.env.GEMINI_API_KEY}`;

    let aiResponse;
    try {
      aiResponse = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
        }),
      });
    } catch (fetchErr) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      console.error('Gemini network error:', fetchErr.message);
      return res.status(502).json({
        error: 'Unable to reach AI provider. Please try again.',
      });
    }

    const data = await aiResponse.json().catch(() => ({}));
    if (!aiResponse.ok) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      console.error('Gemini API error:', data);
      return res.status(502).json({
        error: data.error?.message || 'AI provider returned an error',
      });
    }

    const aiText =
      extractTextFromCandidate(data) || 'Sorry, I could not generate a response.';

    applyAutoTitle(session, trimmedContent);
    session.updatedAt = new Date();
    await session.save();

    const aiMessage = await Message.create({
      sessionId: session._id,
      sender: 'ai',
      content: aiText,
    });

    res.status(201).json({
      userMessage,
      aiMessage,
      sessionTitle: session.title,
    });
  } catch (err) {
    console.error('Chat route error:', err);
    res.status(500).json({ error: 'Failed to process chat message' });
  }
});

// POST /api/chat/stream - Live token-by-token streaming via SSE
router.post('/stream', auth, chatLimiter, async (req, res) => {
  const upstreamController = new AbortController();
  let clientAborted = false;
  let userMessage = null;
  let fullText = '';

  const onClientClose = () => {
    if (!res.writableEnded) {
      clientAborted = true;
      upstreamController.abort();
    }
  };
  res.on('close', onClientClose);

  const sendEvent = createSseSender(res, () => clientAborted);

  try {
    const context = await validateAndLoadSession(req, res);
    if (!context) return;
    const { session, trimmedContent } = context;

    userMessage = await Message.create({
      sessionId: session._id,
      sender: 'user',
      content: trimmedContent,
    });

    const [contents, customInstructions] = await Promise.all([
      buildRecentContents(session._id, 20),
      loadUserCustomInstructions(req.user.id),
    ]);
    const systemPrompt = buildSystemPrompt(
      session.category,
      customInstructions
    );

    const streamApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`;

    let aiResponse;
    try {
      aiResponse = await fetch(streamApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
        }),
        signal: upstreamController.signal,
      });
    } catch (fetchErr) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      if (clientAborted) return;
      console.error('Gemini stream network error:', fetchErr.message);
      return res.status(502).json({
        error: 'Unable to reach AI provider. Please try again.',
      });
    }

    if (!aiResponse.ok) {
      const errData = await aiResponse.json().catch(() => ({}));
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      if (clientAborted) return;
      console.error('Gemini stream API error:', errData);
      return res.status(502).json({
        error: errData.error?.message || 'AI provider returned an error',
      });
    }

    if (!aiResponse.body) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      if (clientAborted) return;
      return res.status(502).json({
        error: 'AI provider did not return a readable stream.',
      });
    }

    if (clientAborted) {
      await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      return;
    }

    startSseHeaders(res);
    sendEvent('start', { userMessage });

    // Save session metadata before creating the AI message so Message.create is always the final write
    const commitStreamed = async (textToSave) => {
      applyAutoTitle(session, trimmedContent);
      session.updatedAt = new Date();
      await session.save();
      return Message.create({
        sessionId: session._id,
        sender: 'ai',
        content: textToSave,
      });
    };

    try {
      await readGeminiStream(aiResponse, {
        isClientAborted: () => clientAborted,
        onChunk: (chunkText) => {
          fullText += chunkText;
          sendEvent('chunk', { text: chunkText });
        },
      });
    } catch (streamErr) {
      if (clientAborted || streamErr?.name === 'AbortError') {
        if (fullText.trim()) {
          await commitStreamed(fullText).catch(() => {});
        } else {
          await Message.findByIdAndDelete(userMessage._id).catch(() => {});
        }
        return;
      }

      console.error('Gemini stream read error:', streamErr.message);
      if (fullText.trim()) {
        const partialAiMessage = await commitStreamed(fullText);
        sendEvent('error', {
          error: streamErr.message || 'Response was interrupted.',
          rolledBack: false,
          userMessage,
          aiMessage: partialAiMessage,
          sessionTitle: session.title,
        });
      } else {
        await Message.findByIdAndDelete(userMessage._id).catch(() => {});
        sendEvent('error', {
          error: streamErr.message || 'Failed to stream AI response.',
          rolledBack: true,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }

    if (clientAborted) {
      if (fullText.trim()) {
        await commitStreamed(fullText).catch(() => {});
      } else {
        await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      }
      return;
    }

    const finalText = fullText || 'Sorry, I could not generate a response.';
    const aiMessage = await commitStreamed(finalText);

    sendEvent('done', {
      userMessage,
      aiMessage,
      sessionTitle: session.title,
    });

    if (!res.writableEnded) {
      res.end();
    }
  } catch (err) {
    console.error('Stream chat route error:', err);
    if (!res.headersSent) {
      if (userMessage) {
        await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      }
      if (!clientAborted) {
        return res.status(500).json({ error: 'Failed to process chat stream' });
      }
      return;
    }

    if (!clientAborted && !res.writableEnded) {
      sendEvent('error', {
        error: 'Failed to finalize streamed message.',
        rolledBack: false,
      });
      res.end();
    }
  } finally {
    res.removeListener('close', onClientClose);
  }
});

// POST /api/chat/regenerate - Regenerate an AI message via SSE (trims later turns after success)
router.post('/regenerate', auth, chatLimiter, async (req, res) => {
  const upstreamController = new AbortController();
  let clientAborted = false;
  let fullText = '';

  const onClientClose = () => {
    if (!res.writableEnded) {
      clientAborted = true;
      upstreamController.abort();
    }
  };
  res.on('close', onClientClose);

  const sendEvent = createSseSender(res, () => clientAborted);

  try {
    const { sessionId, messageId } = req.body || {};

    if (typeof sessionId !== 'string' || !OBJECT_ID_REGEX.test(sessionId)) {
      return res.status(400).json({ error: 'Valid sessionId is required' });
    }

    if (typeof messageId !== 'string' || !OBJECT_ID_REGEX.test(messageId)) {
      return res.status(400).json({ error: 'Valid messageId is required' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(503)
        .json({ error: 'AI service is not configured on the server' });
    }

    const session = await Session.findOne({
      _id: sessionId,
      userId: req.user.id,
    });
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const targetMsg = await Message.findOne({
      _id: messageId,
      sessionId: session._id,
    });
    if (!targetMsg) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (targetMsg.sender !== 'ai') {
      return res
        .status(400)
        .json({ error: 'Only AI messages can be regenerated' });
    }

    const [contents, customInstructions] = await Promise.all([
      buildContentsBeforeMessage(session._id, targetMsg, 20),
      loadUserCustomInstructions(req.user.id),
    ]);
    if (
      contents.length === 0 ||
      contents[contents.length - 1].role !== 'user'
    ) {
      return res.status(400).json({
        error: 'Cannot regenerate without a preceding user message',
      });
    }

    const systemPrompt = buildSystemPrompt(
      session.category,
      customInstructions
    );
    const streamApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`;

    let aiResponse;
    try {
      aiResponse = await fetch(streamApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
        }),
        signal: upstreamController.signal,
      });
    } catch (fetchErr) {
      if (clientAborted) return;
      console.error('Gemini regenerate network error:', fetchErr.message);
      return res.status(502).json({
        error: 'Unable to reach AI provider. Please try again.',
      });
    }

    if (!aiResponse.ok) {
      const errData = await aiResponse.json().catch(() => ({}));
      if (clientAborted) return;
      console.error('Gemini regenerate API error:', errData);
      return res.status(502).json({
        error: errData.error?.message || 'AI provider returned an error',
      });
    }

    if (!aiResponse.body) {
      if (clientAborted) return;
      return res.status(502).json({
        error: 'AI provider did not return a readable stream.',
      });
    }

    if (clientAborted) return;

    startSseHeaders(res);
    sendEvent('start', { messageId: String(targetMsg._id) });

    // Parallelize deleteMany + session.save before Message.create so AI message creation is the final write
    const commitRegenerated = async (textToSave) => {
      session.updatedAt = new Date();
      await Promise.all([
        Message.deleteMany({
          sessionId: session._id,
          $or: [
            { createdAt: { $gt: targetMsg.createdAt } },
            { createdAt: targetMsg.createdAt, _id: { $gte: targetMsg._id } },
          ],
        }),
        session.save(),
      ]);

      return Message.create({
        sessionId: session._id,
        sender: 'ai',
        content: textToSave,
      });
    };

    try {
      await readGeminiStream(aiResponse, {
        isClientAborted: () => clientAborted,
        onChunk: (chunkText) => {
          fullText += chunkText;
          sendEvent('chunk', { text: chunkText });
        },
      });
    } catch (streamErr) {
      if (clientAborted || streamErr?.name === 'AbortError') {
        if (fullText.trim()) {
          await commitRegenerated(fullText).catch(() => {});
        }
        return;
      }

      console.error('Gemini regenerate read error:', streamErr.message);
      if (fullText.trim()) {
        const partialAiMessage = await commitRegenerated(fullText);
        sendEvent('error', {
          error: streamErr.message || 'Response was interrupted.',
          rolledBack: false,
          aiMessage: partialAiMessage,
          sessionTitle: session.title,
        });
      } else {
        sendEvent('error', {
          error: streamErr.message || 'Failed to regenerate AI response.',
          rolledBack: true,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }

    if (clientAborted) {
      if (fullText.trim()) {
        await commitRegenerated(fullText).catch(() => {});
      }
      return;
    }

    const finalText = fullText || 'Sorry, I could not generate a response.';
    const aiMessage = await commitRegenerated(finalText);

    sendEvent('done', {
      aiMessage,
      sessionTitle: session.title,
    });

    if (!res.writableEnded) {
      res.end();
    }
  } catch (err) {
    console.error('Regenerate chat route error:', err);
    if (!res.headersSent) {
      if (!clientAborted) {
        return res.status(500).json({ error: 'Failed to regenerate response' });
      }
      return;
    }

    if (!clientAborted && !res.writableEnded) {
      sendEvent('error', {
        error: 'Failed to finalize regenerated response.',
        rolledBack: !fullText.trim(),
      });
      res.end();
    }
  } finally {
    res.removeListener('close', onClientClose);
  }
});

// POST /api/chat/edit - Edit a user message, trim later turns, and stream a new AI reply via SSE
router.post('/edit', auth, chatLimiter, async (req, res) => {
  const upstreamController = new AbortController();
  let clientAborted = false;
  let fullText = '';

  const onClientClose = () => {
    if (!res.writableEnded) {
      clientAborted = true;
      upstreamController.abort();
    }
  };
  res.on('close', onClientClose);

  const sendEvent = createSseSender(res, () => clientAborted);

  try {
    const { sessionId, messageId, content } = req.body || {};

    if (typeof sessionId !== 'string' || !OBJECT_ID_REGEX.test(sessionId)) {
      return res.status(400).json({ error: 'Valid sessionId is required' });
    }

    if (typeof messageId !== 'string' || !OBJECT_ID_REGEX.test(messageId)) {
      return res.status(400).json({ error: 'Valid messageId is required' });
    }

    const trimmedContent = typeof content === 'string' ? content.trim() : '';
    if (!trimmedContent) {
      return res.status(400).json({ error: 'Message content is required' });
    }

    if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      return res.status(400).json({
        error: `Message must be ${MAX_CONTENT_LENGTH} characters or fewer`,
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res
        .status(503)
        .json({ error: 'AI service is not configured on the server' });
    }

    const session = await Session.findOne({
      _id: sessionId,
      userId: req.user.id,
    });
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const targetMsg = await Message.findOne({
      _id: messageId,
      sessionId: session._id,
    });
    if (!targetMsg) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (targetMsg.sender !== 'user') {
      return res
        .status(400)
        .json({ error: 'Only user messages can be edited' });
    }

    const [priorContents, customInstructions] = await Promise.all([
      buildContentsBeforeMessage(session._id, targetMsg, 19),
      loadUserCustomInstructions(req.user.id),
    ]);
    const contents = [
      ...priorContents,
      { role: 'user', parts: [{ text: trimmedContent }] },
    ];

    const systemPrompt = buildSystemPrompt(
      session.category,
      customInstructions
    );
    const streamApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${process.env.GEMINI_API_KEY}`;

    let aiResponse;
    try {
      aiResponse = await fetch(streamApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
        }),
        signal: upstreamController.signal,
      });
    } catch (fetchErr) {
      if (clientAborted) return;
      console.error('Gemini edit network error:', fetchErr.message);
      return res.status(502).json({
        error: 'Unable to reach AI provider. Please try again.',
      });
    }

    if (!aiResponse.ok) {
      const errData = await aiResponse.json().catch(() => ({}));
      if (clientAborted) return;
      console.error('Gemini edit API error:', errData);
      return res.status(502).json({
        error: errData.error?.message || 'AI provider returned an error',
      });
    }

    if (!aiResponse.body) {
      if (clientAborted) return;
      return res.status(502).json({
        error: 'AI provider did not return a readable stream.',
      });
    }

    if (clientAborted) return;

    startSseHeaders(res);
    sendEvent('start', { messageId: String(targetMsg._id) });

    // Parallelize deleteMany + targetMsg.save + session.save before Message.create so AI message creation is the final write
    const commitEdited = async (textToSave) => {
      targetMsg.content = trimmedContent;
      session.updatedAt = new Date();
      await Promise.all([
        Message.deleteMany({
          sessionId: session._id,
          $or: [
            { createdAt: { $gt: targetMsg.createdAt } },
            { createdAt: targetMsg.createdAt, _id: { $gt: targetMsg._id } },
          ],
        }),
        targetMsg.save(),
        session.save(),
      ]);

      const aiMessage = await Message.create({
        sessionId: session._id,
        sender: 'ai',
        content: textToSave,
      });

      return { userMessage: targetMsg, aiMessage };
    };

    try {
      await readGeminiStream(aiResponse, {
        isClientAborted: () => clientAborted,
        onChunk: (chunkText) => {
          fullText += chunkText;
          sendEvent('chunk', { text: chunkText });
        },
      });
    } catch (streamErr) {
      if (clientAborted || streamErr?.name === 'AbortError') {
        if (fullText.trim()) {
          await commitEdited(fullText).catch(() => {});
        }
        return;
      }

      console.error('Gemini edit read error:', streamErr.message);
      if (fullText.trim()) {
        const { userMessage, aiMessage } = await commitEdited(fullText);
        sendEvent('error', {
          error: streamErr.message || 'Response was interrupted.',
          rolledBack: false,
          userMessage,
          aiMessage,
          sessionTitle: session.title,
        });
      } else {
        sendEvent('error', {
          error: streamErr.message || 'Failed to stream edited response.',
          rolledBack: true,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
      return;
    }

    if (clientAborted) {
      if (fullText.trim()) {
        await commitEdited(fullText).catch(() => {});
      }
      return;
    }

    const finalText = fullText || 'Sorry, I could not generate a response.';
    const { userMessage, aiMessage } = await commitEdited(finalText);

    sendEvent('done', {
      userMessage,
      aiMessage,
      sessionTitle: session.title,
    });

    if (!res.writableEnded) {
      res.end();
    }
  } catch (err) {
    console.error('Edit chat route error:', err);
    if (!res.headersSent) {
      if (!clientAborted) {
        return res.status(500).json({ error: 'Failed to edit and resend' });
      }
      return;
    }

    if (!clientAborted && !res.writableEnded) {
      sendEvent('error', {
        error: 'Failed to finalize edited response.',
        rolledBack: !fullText.trim(),
      });
      res.end();
    }
  } finally {
    res.removeListener('close', onClientClose);
  }
});

module.exports = router;