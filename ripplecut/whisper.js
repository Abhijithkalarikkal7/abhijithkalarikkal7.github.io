let recognize;
self.onmessage = async ({ data }) => {
  try {
    if (!recognize) {
      const { pipeline, env } =
        await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
      env.allowLocalModels = false;
      env.backends.onnx.wasm.numThreads = 1;
      recognize = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny', {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: (event) => {
          if (event.status === 'progress')
            self.postMessage({
              status: 'Loading ' + event.file + ' · ' + Math.round(event.progress) + '%',
            });
        },
      });
      self.postMessage({ ready: true });
      return;
    }
    const result = await recognize(data.audio, {
      return_timestamps: true,
      task: 'transcribe',
      ...(data.language ? { language: data.language } : {}),
    });
    self.postMessage({ chunks: result.chunks });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
