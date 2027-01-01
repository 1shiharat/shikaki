module.exports = function approveFixture(db: import('../main/context').Store, root: string) {
  const { trustFolder, inspectFolder } = require('../dist/main/storage/trust')
  trustFolder(db, root, inspectFolder(db, root).id)
}
