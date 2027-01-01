'use strict';
// Tiny event hub: main-process modules emit here, main.js forwards to the renderer.
const { EventEmitter } = require('events');
module.exports = new EventEmitter();
