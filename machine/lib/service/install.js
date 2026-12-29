'use strict';
// Do not add super, instance fields, private names, or static blocks to method classes.
// Replacing emitEvent on MachineService.prototype does not change the default identity check.
function installMethods(target, classes) {
  for (const source of classes) {
    for (const key of Reflect.ownKeys(source)) {
      const descriptor = Object.getOwnPropertyDescriptor(source, key);
      if (!['length', 'name', 'prototype'].includes(key) || ((key === 'length' || key === 'name') && (descriptor.writable || descriptor.enumerable))) throw Error(`Static member ${String(key)} on ${source.name}`);
    }
    for (const key of Reflect.ownKeys(source.prototype)) {
      if (key === 'constructor') continue;
      const descriptor = Object.getOwnPropertyDescriptor(source.prototype, key);
      if (!Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'function') throw Error(`Non-method ${String(key)} on ${source.name}`);
      if (Object.hasOwn(target.prototype, key)) throw Error(`Duplicate method ${String(key)} on ${source.name}`);
      Object.defineProperty(target.prototype, key, descriptor);
    }
  }
}
module.exports = { installMethods };
