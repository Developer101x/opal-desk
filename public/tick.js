// Background tabs throttle page timers to as little as one per minute. A worker's timer keeps its pace,
// so the room page asks this worker when to check the settlement state.
setInterval(()=>postMessage(0),3000);
