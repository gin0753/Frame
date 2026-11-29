// Non-secret defaults loaded only by the API/web development package scripts.
// Keep explicit operator settings. Build/start never preload this module.
process.env.FRAME_LOCAL_API_PROXY ??= 'true';
process.env.FRAME_WEB_ORIGIN ??= 'http://127.0.0.1:3000';
