'use strict'

if (process.platform !== 'darwin') {
  console.error('ChromaComfort Bridge needs a Mac with Bluetooth.')
  process.exit(1)
}
