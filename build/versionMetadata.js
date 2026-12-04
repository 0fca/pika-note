const { createHash, randomUUID } = require('node:crypto');
const packageJson = require('../package.json');

function createVersionMetadata(env = process.env) {
  const buildId = env.BUILD_NUMBER || env.VUE_APP_BUILD_NUMBER
    || (env.BUILD ? `${env.MAJOR || 0}.${env.MINOR || 0}.${env.BUILD}` : `${packageJson.version}-${randomUUID()}`);
  const hash = createHash('sha256').update(buildId).digest('hex').slice(0, 20);
  return { buildId, file: `build-version.${hash}.json` };
}

class VersionMetadataPlugin {
  constructor(metadata) {
    this.metadata = metadata;
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('VersionMetadataPlugin', compilation => {
      compilation.hooks.processAssets.tap({
        name: 'VersionMetadataPlugin',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL
      }, () => {
        const source = value => new compiler.webpack.sources.RawSource(JSON.stringify(value));
        compilation.emitAsset('build-version.json', source({ file: this.metadata.file }));
        compilation.emitAsset(this.metadata.file, source({ buildId: this.metadata.buildId }));
      });
    });
  }
}

module.exports = { createVersionMetadata, VersionMetadataPlugin };
