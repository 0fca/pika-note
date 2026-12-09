function renderUpdatingPage(source, messages) {
  const subset = Object.fromEntries(Object.entries(messages).map(([locale, catalog]) => [locale, catalog.updating]));
  return source.replace('/* PIKA_UPDATING_LOCALES */ {}', JSON.stringify(subset).replace(/</g, '\\u003c'));
}

class LocalizedUpdatingPagePlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('LocalizedUpdatingPagePlugin', compilation => {
      compilation.hooks.processAssets.tapPromise({
        name: 'LocalizedUpdatingPagePlugin',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_INLINE
      }, async () => {
        const asset = compilation.getAsset('updating.html');
        if (!asset) return;
        const { messages } = await import('../src/i18n/messages.mjs');
        compilation.updateAsset('updating.html', new compiler.webpack.sources.RawSource(
          renderUpdatingPage(asset.source.source().toString(), messages)
        ));
      });
    });
  }
}

module.exports = { renderUpdatingPage, LocalizedUpdatingPagePlugin };
