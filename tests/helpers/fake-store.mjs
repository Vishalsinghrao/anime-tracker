// An in-memory stand-in for Netlify Blobs, with the same conditional writes.
export function fakeStore() {
    const data = new Map();
    let version = 0;
    return {
        data: data,
        async get(key) {
            return data.has(key) ? structuredClone(data.get(key).value) : null;
        },
        async getWithMetadata(key) {
            if (!data.has(key)) {
                return null;
            }
            const entry = data.get(key);
            return { data: structuredClone(entry.value), etag: entry.etag };
        },
        async setJSON(key, value, options = {}) {
            const entry = data.get(key);
            if (options.onlyIfNew && entry) {
                return { modified: false };
            }
            if (options.onlyIfMatch && (!entry || entry.etag !== options.onlyIfMatch)) {
                return { modified: false };
            }
            version = version + 1;
            data.set(key, { value: structuredClone(value), etag: "v" + version });
            return { modified: true, etag: "v" + version };
        }
    };
}
