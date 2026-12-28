const express = require('express');
const Session = require('../models/Session');
const Message = require('../models/Message');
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

async function buildRecentContents(sessionId) {
  const recentHistory = await Message.find({ sessionId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(20);
  const history = recentHistory.reverse();

  return history.map((msg) => ({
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

// POST /api/chat - Non-streaming reply (kept for compatibility and CLI tests)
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

    const contents = await buildRecentContents(session._id);
    const systemPrompt =
      CATEGORY_PROMPTS[session.category] || CATEGORY_PROMPTS.casual;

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

    const aiMessage = await Message.create({
      sessionId: session._id,
      sender: 'ai',
      content: aiText,
    });

    session.updatedAt = new Date();
    await session.save();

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

  const sendEvent = (event, payload) => {
    if (clientAborted || res.writableEnded) return;
    res.write(`event: ${event}\ndata:${JSON.stringify(payload)}\n\n`);
  };

  try {
    const context = await validateAndLoadSession(req, res);
    if (!context) return;
    const { session, trimmedContent } = context;

    userMessage = await Message.create({
      sessionId: session._id,
      sender: 'user',
      content: trimmedContent,
    });

    const contents = await buildRecentContents(session._id);
    const systemPrompt =
      CATEGORY_PROMPTS[session.category] || CATEGORY_PROMPTS.casual;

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

    // Flush SSE headers only after validation and upstream 200 OK
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    sendEvent('start', { userMessage });

    const reader = aiResponse.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    const processLine = (line) => {
      if (!line.startsWith('data:')) return;
      const dataStr = line.slice(5).trim();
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
        fullText += chunkText;
        sendEvent('chunk', { text: chunkText });
      }
    };

    try {
      while (!clientAborted) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const line of lines) {
          processLine(line);
        }
      }

      if (!clientAborted) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          processLine(buffer.trim());
        }
      }
    } catch (streamErr) {
      if (clientAborted || streamErr?.name === 'AbortError') {
        if (fullText.trim()) {
          applyAutoTitle(session, trimmedContent);
          await Message.create({
            sessionId: session._id,
            sender: 'ai',
            content: fullText,
          }).catch(() => {});
          session.updatedAt = new Date();
          await session.save().catch(() => {});
        } else {
          await Message.findByIdAndDelete(userMessage._id).catch(() => {});
        }
        return;
      }

      console.error('Gemini stream read error:', streamErr.message);
      if (fullText.trim()) {
        applyAutoTitle(session, trimmedContent);
        const partialAiMessage = await Message.create({
          sessionId: session._id,
          sender: 'ai',
          content: fullText,
        });
        session.updatedAt = new Date();
        await session.save();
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
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // Reader may already be released after abort
      }
    }

    if (clientAborted) {
      if (fullText.trim()) {
        applyAutoTitle(session, trimmedContent);
        await Message.create({
          sessionId: session._id,
          sender: 'ai',
          content: fullText,
        }).catch(() => {});
        session.updatedAt = new Date();
        await session.save().catch(() => {});
      } else {
        await Message.findByIdAndDelete(userMessage._id).catch(() => {});
      }
      return;
    }

    const finalText = fullText || 'Sorry, I could not generate a response.';
    applyAutoTitle(session, trimmedContent);

    const aiMessage = await Message.create({
      sessionId: session._id,
      sender: 'ai',
      content: finalText,
    });

    session.updatedAt = new Date();
    await session.save();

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

module.exports = router;