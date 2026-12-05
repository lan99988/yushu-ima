const routes = (read, write) => Object.freeze({read: Object.freeze(read), write: Object.freeze(write)});

export const IMA_ROUTES = Object.freeze({
 notes: routes(['list', 'search', 'get', 'list_notebooks', 'notebook.list'], ['create', 'append', 'rename', 'delete', 'restore']),
 kb: routes(['kb.list', 'kb.addable', 'kb.get', 'folder.list', 'knowledge.search', 'media.info', 'media.read'],
  ['kb.create', 'folder.create', 'text.create', 'file.upload', 'url.import', 'note.associate', 'media.export']),
});
