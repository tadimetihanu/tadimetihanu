const { decryptSecret } = require('./crypto');

const RAW_B64_KEY_RE = /^[A-Za-z0-9+/]{40,}={0,2}$/;

/**
 * Resolves an Azure Blob / ADLS target into a normalized connection string,
 * account name, and account key. Explicit secret_key / access_key fields take
 * precedence over stale embedded values inside endpoint, while guarding against
 * a raw base64 Storage Account Key pasted into endpoint or access_key.
 */
function resolveAzureConnection(target = {}) {
    let connStr = decryptSecret(target.endpoint || '').trim();
    let explicitName = decryptSecret(target.access_key || '').trim();
    let explicitKey = decryptSecret(target.secret_key || '').trim();

    connStr = connStr
        .replace(/\.dfs\.core\.windows\.net/gi, '.blob.core.windows.net')
        .replace(/EndpointSuffix=dfs\.core\.windows\.net/gi, 'EndpointSuffix=core.windows.net');

    const hasSas = /SharedAccessSignature=/i.test(connStr);

    // Guard: if the user pasted the base64 Account Key into access_key (Access Key ID field)
    if (RAW_B64_KEY_RE.test(explicitName)) {
        if (!explicitKey) {
            explicitKey = explicitName;
        }
        explicitName = '';
    }

    if (connStr && /AccountKey=/i.test(connStr) && !hasSas) {
        if (explicitKey) {
            connStr = connStr.replace(/AccountKey=[^;]+/i, `AccountKey=${explicitKey}`);
        }
        if (explicitName && /AccountName=/i.test(connStr)) {
            connStr = connStr.replace(/AccountName=[^;]+/i, `AccountName=${explicitName}`);
        }
    } else if (!hasSas) {
        let accountName = explicitName;
        let accountKey = explicitKey;
        const looksLikeRawKey = RAW_B64_KEY_RE.test(connStr);

        if (looksLikeRawKey) {
            if (!accountKey) accountKey = connStr;
            if (!accountName) {
                throw new Error(
                    'Endpoint URL contains a raw Azure Account Key without an Account Name. ' +
                    'Paste the full Azure Connection String (DefaultEndpointsProtocol=https;AccountName=<account>;AccountKey=<key>;EndpointSuffix=core.windows.net) ' +
                    'or set Storage Account Name in Access Key ID.'
                );
            }
        } else if (!accountName && connStr.includes('.blob.core.windows.net')) {
            const match = connStr.match(/https?:\/\/([^.]+)\.blob\.core\.windows\.net/i);
            if (match) accountName = match[1];
        } else if (!accountName && connStr && !connStr.includes('.') && !connStr.includes(';') && !connStr.includes('/')) {
            accountName = connStr;
        }

        if (!accountName && accountKey) {
            throw new Error(
                'Storage Account Name is missing (Access Key ID held a base64 key instead of the account name, e.g. inseeksadls).'
            );
        }

        if (accountName && accountKey) {
            connStr = `DefaultEndpointsProtocol=https;AccountName=${accountName};AccountKey=${accountKey};EndpointSuffix=core.windows.net`;
        }
    }

    const nameMatch = connStr.match(/AccountName=([^;]+)/i);
    const keyMatch = connStr.match(/AccountKey=([^;]+)/i);

    return {
        connStr,
        accountName: (nameMatch ? nameMatch[1] : explicitName).trim(),
        accountKey: (keyMatch ? keyMatch[1] : explicitKey).trim()
    };
}

module.exports = { resolveAzureConnection };
