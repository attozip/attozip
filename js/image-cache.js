/* Progressive Cloudinary images with persistent browser-side caching.
   Image files are stored as Blobs in IndexedDB (not localStorage, which is
   intended for small text values and has a much smaller quota). */
(() => {
  'use strict';

  const DB_NAME = 'attozip-cloudinary-images';
  const DB_VERSION = 1;
  const STORE_NAME = 'images';
  const MAX_CACHE_BYTES = 120 * 1024 * 1024;
  const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  const inFlight = new Map();

  let databasePromise;

  function openDatabase() {
    if (databasePromise) return databasePromise;

    databasePromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB is not available in this browser context.'));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: 'url' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open image cache.'));
      request.onblocked = () => reject(new Error('Image cache upgrade is blocked by another tab.'));
    });

    return databasePromise;
  }

  async function getRecord(url) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(url);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error('Could not read cached image.'));
    });
  }

  async function putRecord(record) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(record);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not save cached image.'));
      transaction.onabort = () => reject(transaction.error || new Error('Image cache write was aborted.'));
    });
  }

  async function deleteRecord(url) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(url);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Could not remove cached image.'));
    });
  }

  async function trimCache() {
    try {
      const database = await openDatabase();
      const records = await new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
      });

      let totalBytes = records.reduce((sum, item) => {
        return sum + (item.previewBlob?.size || 0) + (item.fullBlob?.size || 0);
      }, 0);

      if (totalBytes <= MAX_CACHE_BYTES) return;

      records.sort((a, b) => (a.lastUsed || 0) - (b.lastUsed || 0));
      for (const record of records) {
        if (totalBytes <= MAX_CACHE_BYTES) break;
        totalBytes -= (record.previewBlob?.size || 0) + (record.fullBlob?.size || 0);
        await deleteRecord(record.url);
      }
    } catch (_) {
      // Image display must continue even when the browser refuses cache cleanup.
    }
  }

  function saveRecord(url, update) {
    return getRecord(url)
      .catch(() => null)
      .then(existing => putRecord({
        ...(existing || {}),
        ...update,
        url,
        lastUsed: Date.now()
      }))
      .then(trimCache)
      .catch(() => {
        // Quota/private-mode/storage errors should never prevent the image loading.
      });
  }

  function makePreviewUrl(fullUrl) {
    const uploadPath = '/image/upload/';
    if (!fullUrl.includes(uploadPath)) return fullUrl;

    // Cloudinary delivers a tiny, blurred preview before the original image.
    return fullUrl.replace(
      uploadPath,
      `${uploadPath}w_64,c_limit,q_12,e_blur:1000,f_auto/`
    );
  }

  function fetchBlob(url) {
    if (inFlight.has(url)) return inFlight.get(url);

    const task = fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      cache: 'force-cache'
    }).then(response => {
      if (!response.ok) throw new Error(`Image request failed (${response.status}).`);
      return response.blob();
    }).then(blob => {
      if (!blob || !blob.size) throw new Error('Cloudinary returned an empty image.');
      return blob;
    }).finally(() => inFlight.delete(url));

    inFlight.set(url, task);
    return task;
  }

  function applyBlob(img, blob, qualityStage) {
    const objectUrl = URL.createObjectURL(blob);
    const previousUrl = img.dataset.imageObjectUrl;

    img.dataset.imageObjectUrl = objectUrl;
    img.dataset.imageStage = qualityStage;
    img.classList.toggle('attozip-image-preview', qualityStage === 'preview');
    img.classList.toggle('attozip-image-ready', qualityStage === 'full');
    img.src = objectUrl;

    if (previousUrl && previousUrl.startsWith('blob:')) {
      window.setTimeout(() => URL.revokeObjectURL(previousUrl), 1500);
    }
  }

  function applyRemoteFallback(img, previewUrl, fullUrl) {
    img.dataset.imageStage = 'remote-preview';
    img.src = previewUrl;

    const showFull = () => {
      img.removeEventListener('load', showFull);
      img.removeEventListener('error', showFull);
      img.src = fullUrl;
      img.classList.add('attozip-image-ready');
    };

    img.addEventListener('load', showFull, { once: true });
    img.addEventListener('error', showFull, { once: true });
  }

  async function loadCloudinaryImage(img) {
    if (img.dataset.imageLoading === 'true' || img.dataset.imageStage === 'full') return;

    const fullUrl = img.dataset.cloudSrc;
    if (!fullUrl) return;

    img.dataset.imageLoading = 'true';
    const previewUrl = makePreviewUrl(fullUrl);

    try {
      let cached = await getRecord(fullUrl).catch(() => null);

      if (cached?.previewBlob) {
        applyBlob(img, cached.previewBlob, 'preview');
      }

      if (cached?.fullBlob) {
        applyBlob(img, cached.fullBlob, 'full');
        saveRecord(fullUrl, { lastUsed: Date.now() });
        return;
      }

      if (!cached?.previewBlob) {
        const previewBlob = await fetchBlob(previewUrl);
        applyBlob(img, previewBlob, 'preview');
        await saveRecord(fullUrl, { previewBlob });
      }

      const fullBlob = await fetchBlob(fullUrl);
      applyBlob(img, fullBlob, 'full');
      await saveRecord(fullUrl, { fullBlob });
    } catch (error) {
      // If IndexedDB or cross-origin Blob fetching is unavailable, keep the
      // image usable with normal Cloudinary image requests.
      if (img.dataset.imageStage !== 'full') {
        applyRemoteFallback(img, previewUrl, fullUrl);
      }
      img.dataset.imageCacheError = error?.message || 'Image cache unavailable';
    } finally {
      img.dataset.imageLoading = 'false';
    }
  }

  function initialise() {
    const images = Array.from(document.querySelectorAll('img[data-cloud-src]'));
    if (!images.length) return;

    images.forEach(img => {
      if (!img.getAttribute('src')) img.setAttribute('src', TRANSPARENT_PIXEL);
      img.classList.add('attozip-cloud-image');
    });

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          loadCloudinaryImage(entry.target);
        });
      }, { rootMargin: '320px 0px', threshold: 0.01 });

      images.forEach(img => observer.observe(img));
    } else {
      images.forEach(loadCloudinaryImage);
    }

    // Request persistent storage where the browser supports it.
    if (navigator.storage?.persist) {
      navigator.storage.persist().catch(() => {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialise, { once: true });
  } else {
    initialise();
  }
})();
