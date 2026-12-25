// Tailwind dựng tĩnh lúc build (thay thẻ <script> CDN). Ghim 3.4.17 = đúng bản CDN từng phục vụ.
// Giữ preflight: app ngầm dựa vào lớp reset này (nút trong suốt, viền 0, canvas/img block…).
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: { extend: {} },
  plugins: [],
};
