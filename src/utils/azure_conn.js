const { decryptSecret } = require('./crypto');

/**
 * Resolves an Azure Blob / ADLS target into a normalized connection string,
 * account name, and account key. Explicit secret_key / access_key fields take
 * precedence over stale embedded values inside endpoint.
 */
function resolveAzureConnection(target = {}) {
    let connStr = decryptSecret(target.endpoint || '').trim();
    const explicitName = decryptSecret(target.access_key || '').trim();
    const explicitKey = decryptSecret(target.secret_key || '').trim();

    connStr = connStr
        .replace(/\.dfs\.core\.windows\.net/gi, '.blob.core.windows.net')
        .replace(/EndpointSuffix=dfs\.core\.windows\.net/gi, 'EndpointSuffix=core.windows.net');

    const hasSas = /SharedAccessSignature=/i.test(connStr);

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
        const looksLikeRawKey = /^[A-Za-z0-9+/]{40,}={0,2}$/.test(connStr);

        if (looksLikeRawKey) {
            if (!accountKey) accountKey = connStr;
            if (!accountName) {
                throw new Error(
                    'Endpoint URL contains a raw Azure Account Key without an Account Name. ' +
                    'Paste the full Azure Connection String (DefaultEndpointsProtocol=https;AccountName=<account>;AccountKey=<key>;EndpointSuffix=core.windows.net) ' +
                    'or set Access Key ID to your Storage Account Name.'
                );
            }
        } else if (!accountName && connStr.includes('.blob.core.windows.net')) {
            const match = connStr.match(/https?:\/\/([^.]+)\.blob\.core\.windows\.net/i);
            if (match) accountName = match[1];
        } else if (!accountName && connStr && !connStr.includes('.') && !connStr.includes(';') && !connStr.includes('/')) {
            accountName = connStr;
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
