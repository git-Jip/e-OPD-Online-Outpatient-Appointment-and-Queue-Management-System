export function summarizeSecretaryQueue(appointments) {
  const queued = appointments
    .filter((appointment) => appointment.queue)
    .sort((left, right) => {
      const leftPosition = left.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
      const rightPosition = right.queue.boardPosition ?? Number.MAX_SAFE_INTEGER;
      return (
        leftPosition - rightPosition ||
        left.queue.queueNumber - right.queue.queueNumber
      );
    });

  return {
    queued,
    serving: queued.find((appointment) => appointment.queue.status === "SERVING"),
    nextWaiting: queued.find((appointment) => appointment.queue.status === "WAITING"),
  };
}
