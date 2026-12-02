// The app is not an npm workspace (React Native would otherwise share the web
// app's React), so Metro is told where the shared schemas live. Their one
// dependency, zod, resolves to the app's own copy (the same version as the
// repo's), so the bundle carries a single zod.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, '../..');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [path.resolve(repoRoot, 'packages/shared')];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

module.exports = config;
