// esbuild entry: bundles ppu-paddle-ocr/web (+ ppu-ocv/opencv.js) with the same onnxruntime-web instance -> spikes/.build/ppu.js
export { PaddleOcrService } from 'ppu-paddle-ocr/web';
export * as ort from 'onnxruntime-web';
