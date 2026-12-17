const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Resolves the ML service API key from environment variables, or in non-production
 * falls back to a shared runtime-generated local key file under data/.
 */
function resolveMlServiceApiKey() {
    const envKey = (process.env.ML_SERVICE_API_KEY || '').trim();
    if (envKey) return envKey;

    if (process.env.NODE_ENV === 'production') {
        throw new Error('ML_SERVICE_API_KEY environment variable must be set in production');
    }

    const keyPath = path.join(process.cwd(), 'data', '.ml_service_key');
    try {
        if (fs.existsSync(keyPath)) {
            const existing = fs.readFileSync(keyPath, 'utf8').trim();
            if (existing) return existing;
        }
        fs.mkdirSync(path.dirname(keyPath), { recursive: true });
        const generated = crypto.randomBytes(24).toString('hex');
        fs.writeFileSync(keyPath, generated, { mode: 0o600 });
        return generated;
    } catch (_) {
        return crypto.randomBytes(24).toString('hex');
    }
}

module.exports = { resolveMlServiceApiKey };
