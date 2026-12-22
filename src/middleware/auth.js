const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

// ── Rate Limiter: Login (Brute-force protection) ──────────────
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 50,
    skipSuccessfulRequests: true,
    message: { error: 'Too many failed login attempts, please try again later' },
    standardHeaders: true,
    legacyHeaders: false,
});

// ── Auth Middleware: JWT Verification ────────────────────────
function resolveJwtSecret() {
    if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim()) {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable must be set in production');
    }
    console.warn('⚠️ [Auth] JWT_SECRET is not set; using an ephemeral random secret for this dev session.');
    return crypto.randomBytes(32).toString('hex');
}

const SECRET_KEY = resolveJwtSecret();

function authenticate(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = typeof authHeader === 'string' && /^Bearer\s+\S+$/i.test(authHeader) ? authHeader.split(/\s+/)[1] : null;

    if (!token) return res.status(401).json({ error: 'Authentication required' });

    jwt.verify(token, SECRET_KEY, { algorithms: ['HS256'] }, (err, decoded) => {
        if (err || !decoded || decoded.purpose || typeof decoded.user_id !== 'string' || typeof decoded.email !== 'string' || typeof decoded.role !== 'string' || !decoded.role) return res.status(401).json({ error: 'Token expired or invalid' });
        
        req.user = decoded;
        next();
    });
}

function isAdmin(req, res, next) {
    if (req.user && req.user.role === 'admin') next();
    else res.status(403).json({ error: 'Permission denied: Admins only' });
}

module.exports = { 
    authenticate,
    loginLimiter,
    SECRET_KEY,
    isAdmin
};
