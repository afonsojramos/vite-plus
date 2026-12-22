export default {
  staged: {
    format: {
      files: ['*.txt', '!*.gen.txt'],
      fix: 'node tool.mjs fix',
      check: 'node tool.mjs check',
    },
    links: {
      files: '*.txt',
      check: 'node tool.mjs links',
      passFiles: false,
      inputs: ['*.txt', 'links.json'],
    },
  },
};
