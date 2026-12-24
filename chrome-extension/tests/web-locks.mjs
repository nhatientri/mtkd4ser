// Node 22 has no Web Locks: one lock, served in order, as `navigator.locks` does across the panels.
let queue = Promise.resolve();
navigator.locks ??= {
  request(name, task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  },
};
