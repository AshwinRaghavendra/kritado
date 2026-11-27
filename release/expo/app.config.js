const {version} = require('../../package.json');

module.exports = ({config}) => ({
  ...config,
  version,
  android: {...config.android, versionCode: Number(version.split('.').at(-1))}
});
