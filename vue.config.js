const fs = require('fs')
const { createVersionMetadata, VersionMetadataPlugin } = require('./build/versionMetadata')
const { LocalizedUpdatingPagePlugin } = require('./build/localizedUpdatingPage')
const versionMetadata = createVersionMetadata()

module.exports = {
    chainWebpack(config) {
        config.plugin('define').tap(args => {
            args[0]['process.env'].VUE_APP_BUILD_ID = JSON.stringify(versionMetadata.buildId)
            return args
        })
    },
    configureWebpack: {
        plugins: [new VersionMetadataPlugin(versionMetadata), new LocalizedUpdatingPagePlugin()]
    },
    devServer: {
        https: process.env.NODE_ENV === 'development' && fs.existsSync('./cert.pem') && fs.existsSync('./key.pem') 
            ? {
                cert: fs.readFileSync('./cert.pem'),
                key: fs.readFileSync('./key.pem')
            }
            : false,
        port: 8443
    }
}