// EPUB content must never execute script in the reader origin.
export default {
  optimizeDeps: { exclude: ['foliate-js'] },
  plugins: [{
 name: 'sandbox-publications', enforce: 'pre', transform(code, id) {
    if (/foliate-js[\\/](paginator|fixed-layout)\.js/.test(id)) return code.replaceAll('allow-scripts', '')
  } }]
}
