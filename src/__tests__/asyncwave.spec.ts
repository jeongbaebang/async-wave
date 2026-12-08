import { describe, expect, test, vi } from 'vitest';

import { asyncWave } from '../core';

describe('asyncWave', () => {
  const add10 = (value: number) => value + 10;
  const add20 = (value: number) => value + 20;

  describe('기본 파이프라인', () => {
    test('항상 네이티브 Promise 인스턴스를 반환한다', async () => {
      const p1 = asyncWave([10, add10, add20]);
      const p2 = asyncWave([() => 10, add10, add20]);
      const p3 = asyncWave([async () => 10, add10, add20]);

      expect(p1).toBeInstanceOf(Promise);
      expect(p2).toBeInstanceOf(Promise);
      expect(p3).toBeInstanceOf(Promise);

      await expect(p1).resolves.toBe(40);
      await expect(p2).resolves.toBe(40);
      await expect(p3).resolves.toBe(40);
    });

    test('원시값, 객체, 동기/비동기 함수, Promise, thenable을 첫 번째 인자로 받는다', async () => {
      await expect(asyncWave([10, add10, add20])).resolves.toBe(40);

      await expect(
        asyncWave([{ count: 5 }, (obj) => obj.count * 3]),
      ).resolves.toBe(15);

      await expect(asyncWave([() => 10, add10])).resolves.toBe(20);

      await expect(asyncWave([async () => 10, add20])).resolves.toBe(30);

      await expect(asyncWave([Promise.resolve(7), add10])).resolves.toBe(17);

      const customThenable = {
        // biome-ignore lint/suspicious/noThenProperty: 커스텀 thenable 테스트용 객체
        then(onFulfilled: (value: number) => void) {
          onFulfilled(12);
        },
      };
      await expect(asyncWave([customThenable, add10])).resolves.toBe(22);
    });

    test('초기값이 거부된 Promise나 실패하는 thenable이면 거부된다', async () => {
      const rejectedPromise = Promise.reject(new Error('initial promise fail'));
      await expect(asyncWave([rejectedPromise, add10])).rejects.toThrow(
        'initial promise fail',
      );

      const failingThenable = {
        // biome-ignore lint/suspicious/noThenProperty: 실패하는 thenable 테스트용 객체
        then(
          _onFulfilled: (value: number) => void,
          onRejected: (reason: Error) => void,
        ) {
          onRejected(new Error('thenable fail'));
        },
      };
      await expect(asyncWave([failingThenable, add10])).rejects.toThrow(
        'thenable fail',
      );
    });

    test('동기, 비동기, Promise 반환, 중첩 thenable 단계를 섞어 실행한다', async () => {
      const result = await asyncWave([
        2,
        (n) => n + 3,
        async (n) => n * 2,
        (n) => Promise.resolve(n + 5),
        (n) => ({
          // biome-ignore lint/suspicious/noThenProperty: 중첩 thenable 테스트용 객체
          then(
            resolve: (value: {
              then: (innerResolve: (val: string) => void) => void;
            }) => void,
          ) {
            resolve({
              // biome-ignore lint/suspicious/noThenProperty: 내부 thenable 테스트용 객체
              then(innerResolve: (val: string) => void) {
                setTimeout(() => innerResolve(`val:${n}`), 5);
              },
            });
          },
        }),
      ]);

      expect(result).toBe('val:15');
    });
  });

  describe('경계값 및 잘못된 입력', () => {
    test('falsy 값과 특수 원시값을 다음 단계로 그대로 전달한다', async () => {
      const symbolVal = Symbol('wave');

      await expect(asyncWave([0, (v) => v])).resolves.toBe(0);
      await expect(asyncWave(['', (v) => `${v}ok`])).resolves.toBe('ok');
      await expect(asyncWave([false, (v) => v])).resolves.toBe(false);
      await expect(asyncWave([null, (v) => v])).resolves.toBeNull();
      await expect(asyncWave([undefined, (v) => v])).resolves.toBeUndefined();
      await expect(asyncWave([Number.NaN, (v) => v])).resolves.toBeNaN();
      await expect(asyncWave([0n, (v) => v + 1n])).resolves.toBe(1n);
      await expect(asyncWave([symbolVal, (v) => v])).resolves.toBe(symbolVal);
    });

    test('빈 배열을 전달하면 undefined를 반환하고 생명주기 훅을 순서대로 실행한다', async () => {
      const onBefore = vi.fn();
      const onSuccess = vi.fn();
      const onSettled = vi.fn();

      const result = await asyncWave([], {
        onBefore,
        onSuccess,
        onSettled,
      });

      expect(result).toBeUndefined();
      expect(onBefore).toHaveBeenCalledTimes(1);
      expect(onSuccess).toHaveBeenCalledWith(undefined);
      expect(onSettled).toHaveBeenCalledWith(undefined, undefined);
    });

    test('요소가 하나뿐인 배열을 처리한다', async () => {
      await expect(asyncWave([10])).resolves.toBe(10);
      await expect(asyncWave([() => 20])).resolves.toBe(20);
      await expect(asyncWave([async () => 30])).resolves.toBe(30);
    });

    test('10,000단계 파이프라인도 스택 오버플로 없이 끝까지 실행한다', async () => {
      const steps = Array.from({ length: 10_000 }, () => (n: number) => n + 1);
      const result = await asyncWave<number>([0, ...steps]);
      expect(result).toBe(10_000);
    });

    test('첫 번째 인자가 배열이 아니면 TypeError로 거부한다', async () => {
      const onBefore = vi.fn();
      const onError = vi.fn((err: unknown) => {
        expect(err).toBeInstanceOf(TypeError);
      });
      const onSettled = vi.fn();

      // @ts-expect-error 런타임 가드 검증용 잘못된 입력
      await expect(asyncWave(null)).rejects.toThrow(TypeError);
      // @ts-expect-error 런타임 가드 검증용 잘못된 입력
      await expect(asyncWave(undefined)).rejects.toThrow(TypeError);
      // @ts-expect-error 런타임 가드 검증용 잘못된 입력
      await expect(asyncWave(123)).rejects.toThrow(TypeError);
      // @ts-expect-error 런타임 가드 검증용 잘못된 입력
      await expect(asyncWave({})).rejects.toThrow(TypeError);

      await asyncWave(
        // @ts-expect-error 런타임 가드 검증용 잘못된 입력
        'invalid',
        { onBefore, onError, onSettled },
      );

      expect(onBefore).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onSettled).toHaveBeenCalledTimes(1);
      expect(onSettled.mock.calls[0]?.[0]).toBeUndefined();
      expect(onSettled.mock.calls[0]?.[1]).toBeInstanceOf(TypeError);
    });

    test('두 번째 이후 요소가 함수가 아니면 TypeError와 stepIndex를 전달한다', async () => {
      const trailingStep = vi.fn();
      const onError = vi.fn();

      await expect(
        // @ts-expect-error 함수가 아닌 단계에 대한 런타임 가드 검증
        asyncWave([10, 999, trailingStep], { onError }),
      ).resolves.toBeUndefined();

      expect(trailingStep).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);
      expect(onError.mock.calls[0]?.[1]).toEqual({
        phase: 'pipeline',
        stepIndex: 1,
      });

      // @ts-expect-error null 단계에 대한 런타임 가드 검증
      await expect(asyncWave([10, null, trailingStep])).rejects.toThrow(
        TypeError,
      );
      expect(trailingStep).not.toHaveBeenCalled();
    });

    test('잘못된 옵션 값이 들어와도 오류 없이 무시한다', async () => {
      await expect(asyncWave([10, add10], undefined)).resolves.toBe(20);
      // @ts-expect-error 잘못된 옵션 타입에 대한 런타임 가드 검증
      await expect(asyncWave([10, add10], null)).resolves.toBe(20);
      // @ts-expect-error 잘못된 옵션 타입에 대한 런타임 가드 검증
      await expect(asyncWave([10, add10], [])).resolves.toBe(20);
      // @ts-expect-error 잘못된 옵션 타입에 대한 런타임 가드 검증
      await expect(asyncWave([10, add10], 42)).resolves.toBe(20);
    });

    test('입력으로 받은 tasks 배열을 변경하지 않는다', async () => {
      const tasks = [10, add10, add20] as const;
      const result = await asyncWave(tasks);

      expect(result).toBe(40);
      expect(tasks).toEqual([10, add10, add20]);
    });

    test('호출 직후 동기 코드에서 원본 tasks 배열을 비우거나 수정해도 호출 시점의 단계를 실행한다', async () => {
      const mutableTasks: Array<number | ((n: number) => number)> = [
        10,
        add10,
        add20,
      ];
      const clearedPromise = asyncWave<number>(mutableTasks);
      mutableTasks.length = 0;
      await expect(clearedPromise).resolves.toBe(40);

      const pushedTasks: Array<number | ((n: number) => number)> = [10, add10];
      const pushedPromise = asyncWave<number>(pushedTasks);
      pushedTasks.push(add20);
      await expect(pushedPromise).resolves.toBe(20);

      const replacedTasks: Array<number | ((n: number) => number)> = [
        10,
        add10,
      ];
      const replacedPromise = asyncWave<number>(replacedTasks);
      replacedTasks[0] = 999;
      await expect(replacedPromise).resolves.toBe(20);
    });
  });

  describe('비동기 실행 타이밍과 격리', () => {
    test('앞 단계가 뒤 단계보다 느려도 순차 실행 순서를 엄격히 지킨다', async () => {
      const events: string[] = [];

      const result = await asyncWave(
        [
          () => {
            events.push('step0');
            return 1;
          },
          async (n: number) => {
            events.push('step1-start');
            await new Promise((resolve) => setTimeout(resolve, 30));
            events.push('step1-end');
            return n + 1;
          },
          async (n: number) => {
            events.push('step2-start');
            await new Promise((resolve) => setTimeout(resolve, 5));
            events.push('step2-end');
            return n + 1;
          },
        ],
        {
          onBefore: async () => {
            events.push('before-start');
            await new Promise((resolve) => setTimeout(resolve, 10));
            events.push('before-end');
          },
          onSuccess: async () => {
            events.push('success-start');
            await new Promise((resolve) => setTimeout(resolve, 5));
            events.push('success-end');
          },
          onSettled: async () => {
            events.push('settled-start');
            await new Promise((resolve) => setTimeout(resolve, 5));
            events.push('settled-end');
          },
        },
      );

      expect(result).toBe(3);
      expect(events).toEqual([
        'before-start',
        'before-end',
        'step0',
        'step1-start',
        'step1-end',
        'step2-start',
        'step2-end',
        'success-start',
        'success-end',
        'settled-start',
        'settled-end',
      ]);
    });

    test('onBefore는 동기 진입하고 본 파이프라인과 후속 훅은 현재 콜스택이 끝난 뒤 비동기로 실행한다', async () => {
      const order: string[] = [];
      const step = vi.fn((n: number) => {
        order.push('step');
        return n + 1;
      });
      const onBefore = vi.fn(() => {
        order.push('before');
      });

      const promise = asyncWave([1, step], { onBefore }).then((val) => {
        order.push('then');
        return val;
      });
      order.push('after-call');

      expect(onBefore).toHaveBeenCalledTimes(1);
      expect(step).not.toHaveBeenCalled();

      const result = await promise;
      expect(result).toBe(2);
      expect(order).toEqual(['before', 'after-call', 'step', 'then']);
    });

    test('같은 배열과 옵션을 공유해 동시에 실행해도 서로 상태를 침범하지 않는다', async () => {
      let counter = 0;
      const tasks = [
        () => {
          counter += 1;
          return counter;
        },
        async (n: number) => {
          await new Promise((resolve) => setTimeout(resolve, n === 1 ? 20 : 5));
          return n * 10;
        },
      ] as const;

      const settledData: Array<number | undefined> = [];
      const options = {
        onSettled: (data: number | undefined) => {
          settledData.push(data);
        },
      };

      const [r1, r2] = await Promise.all([
        asyncWave(tasks, options),
        asyncWave(tasks, options),
      ]);

      expect(r1).toBe(10);
      expect(r2).toBe(20);
      expect(settledData.sort()).toEqual([10, 20]);
    });

    test('중첩된 asyncWave 호출을 풀어서 반환하고 내부 에러도 전파한다', async () => {
      const result = await asyncWave([
        5,
        (n) => asyncWave([n, (x) => x * 2, (x) => x + 3]),
        (n) => n + 1,
      ]);
      expect(result).toBe(14);

      const nestedError = new Error('inner boom');
      await expect(
        asyncWave([
          5,
          () =>
            asyncWave([
              1,
              () => {
                throw nestedError;
              },
            ]),
        ]),
      ).rejects.toBe(nestedError);
    });
  });

  describe('생명주기 훅', () => {
    describe('onBefore', () => {
      test('동기·비동기 함수를 모두 지원하며 완료된 뒤 tasks[0]을 실행한다', async () => {
        const events: string[] = [];

        const syncRes = await asyncWave(
          [
            () => {
              events.push('sync-task');
              return 10;
            },
          ],
          {
            onBefore: () => {
              events.push('sync-before');
            },
          },
        );
        expect(syncRes).toBe(10);

        await asyncWave(
          [
            () => {
              events.push('async-task');
              return 20;
            },
          ],
          {
            onBefore: async () => {
              events.push('async-before-start');
              await new Promise((resolve) => setTimeout(resolve, 15));
              events.push('async-before-end');
            },
          },
        );

        expect(events).toEqual([
          'sync-before',
          'sync-task',
          'async-before-start',
          'async-before-end',
          'async-task',
        ]);
      });

      test('onBefore가 동기 예외를 던지거나 거부되면 본 체인과 onSuccess를 건너뛰고 onError와 onSettled를 호출한다', async () => {
        const syncErr = new Error('before sync error');
        const step0 = vi.fn();
        const step1 = vi.fn();
        const onSuccess = vi.fn();
        const onError = vi.fn();
        const onSettled = vi.fn();

        await asyncWave([step0, step1], {
          onBefore: () => {
            throw syncErr;
          },
          onSuccess,
          onError,
          onSettled,
        });

        expect(step0).not.toHaveBeenCalled();
        expect(step1).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledWith(syncErr, { phase: 'before' });
        expect(onSettled).toHaveBeenCalledWith(undefined, syncErr);

        const asyncErr = new Error('before async error');
        await expect(
          asyncWave([step0, step1], {
            onBefore: async () => {
              await Promise.reject(asyncErr);
            },
          }),
        ).rejects.toBe(asyncErr);
      });

      test('tasks[0]이 이미 거부된 Promise일 때 onBefore가 실패해도 unhandledRejection이 발생하지 않는다', async () => {
        const unhandledHandler = vi.fn();
        process.on('unhandledRejection', unhandledHandler);

        try {
          const preRejected = Promise.reject(new Error('pre-rejected'));
          const beforeError = new Error('before failed');

          await expect(
            asyncWave([preRejected, add10], {
              onBefore: async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
                throw beforeError;
              },
            }),
          ).rejects.toBe(beforeError);

          await new Promise((resolve) => setTimeout(resolve, 10));
          expect(unhandledHandler).not.toHaveBeenCalled();
        } finally {
          process.off('unhandledRejection', unhandledHandler);
        }
      });
    });

    describe('onSuccess', () => {
      test('비동기 onSuccess가 끝날 때까지 기다리며 반환값이 있어도 파이프라인 결과를 유지한다', async () => {
        let completed = false;

        const voidResult = await asyncWave([10, add10, add20], {
          onSuccess: async (received) => {
            expect(received).toBe(40);
            await new Promise((resolve) => setTimeout(resolve, 15));
            completed = true;
          },
        });

        expect(completed).toBe(true);
        expect(voidResult).toBe(40);

        // @ts-expect-error void 반환 타입을 무시하고 값을 반환할 때의 런타임 동작 검증
        const nonVoidIgnored = await asyncWave([10, add10], {
          onSuccess: () => 9999,
        });
        expect(nonVoidIgnored).toBe(20);
      });

      test('onSuccess 내부에서 예외가 나면 onError와 onSettled로 전달한다', async () => {
        const successError = new Error('onSuccess failed');
        const onError = vi.fn(() => 'recovered');
        const onSettled = vi.fn();

        const result = await asyncWave([10, add10], {
          onSuccess: async () => {
            throw successError;
          },
          onError,
          onSettled,
        });

        expect(result).toBe('recovered');
        expect(onError).toHaveBeenCalledWith(successError, {
          phase: 'success',
        });
        expect(onSettled).toHaveBeenCalledWith(undefined, successError);
      });
    });

    describe('onError', () => {
      test('onError가 값을 반환하면 그 값으로 복구하고 onSettled에는 원본 에러를 전달한다', async () => {
        const boom = new Error('boom');
        const onSuccess = vi.fn();
        const onSettled = vi.fn();

        const recovered = await asyncWave(
          [
            10,
            () => {
              throw boom;
            },
            add10,
          ],
          {
            onSuccess,
            onError: async (error, context) => {
              expect(error).toBe(boom);
              expect(context).toEqual({ phase: 'pipeline', stepIndex: 1 });
              await new Promise((resolve) => setTimeout(resolve, 10));
              return 'fallback-value';
            },
            onSettled,
          },
        );

        expect(recovered).toBe('fallback-value');
        expect(onSuccess).not.toHaveBeenCalled();
        expect(onSettled).toHaveBeenCalledWith(undefined, boom);
      });

      test('onError가 다시 에러를 던지면 새 에러로 거부하고 onSettled에도 새 에러를 전달한다', async () => {
        const original = new Error('original');
        const rethrown = new Error('rethrown');
        const onSettled = vi.fn();

        await expect(
          asyncWave(
            [
              10,
              () => {
                throw original;
              },
            ],
            {
              onError: async () => {
                throw rethrown;
              },
              onSettled,
            },
          ),
        ).rejects.toBe(rethrown);

        expect(onSettled).toHaveBeenCalledWith(undefined, rethrown);
      });

      test('onError가 없으면 원본 에러로 거부하고 unhandledRejection 없이 onSettled를 실행한다', async () => {
        const unhandledHandler = vi.fn();
        process.on('unhandledRejection', unhandledHandler);

        try {
          const boom = new Error('uncaught by onError');
          const onSettled = vi.fn();

          await expect(
            asyncWave(
              [
                10,
                () => {
                  throw boom;
                },
              ],
              { onSettled },
            ),
          ).rejects.toBe(boom);

          expect(onSettled).toHaveBeenCalledWith(undefined, boom);
          expect(unhandledHandler).not.toHaveBeenCalled();
        } finally {
          process.off('unhandledRejection', unhandledHandler);
        }
      });
    });

    describe('onSettled', () => {
      test('성공, 복구, 실패 경로 모두에서 알맞은 (data, error) 인자로 1번씩 실행한다', async () => {
        const onSettledSuccess = vi.fn();
        await asyncWave([10, add10], { onSettled: onSettledSuccess });
        expect(onSettledSuccess).toHaveBeenCalledTimes(1);
        expect(onSettledSuccess).toHaveBeenCalledWith(20, undefined);

        const err1 = new Error('err1');
        const onSettledRecovered = vi.fn();
        await asyncWave(
          [
            10,
            () => {
              throw err1;
            },
          ],
          {
            onError: () => 0,
            onSettled: onSettledRecovered,
          },
        );
        expect(onSettledRecovered).toHaveBeenCalledTimes(1);
        expect(onSettledRecovered).toHaveBeenCalledWith(undefined, err1);

        const err2 = new Error('err2');
        const onSettledFailed = vi.fn();
        await expect(
          asyncWave(
            [
              10,
              () => {
                throw err2;
              },
            ],
            { onSettled: onSettledFailed },
          ),
        ).rejects.toBe(err2);
        expect(onSettledFailed).toHaveBeenCalledTimes(1);
        expect(onSettledFailed).toHaveBeenCalledWith(undefined, err2);
      });

      test('비동기 onSettled가 끝날 때까지 기다리고 반환값은 무시한다', async () => {
        let settledFinished = false;

        const result = await asyncWave([10, add10], {
          onSettled: (async () => {
            await new Promise((resolve) => setTimeout(resolve, 20));
            settledFinished = true;
            return 'should-be-ignored';
          }) as unknown as () => Promise<void>,
        });

        expect(settledFinished).toBe(true);
        expect(result).toBe(20);
      });

      test('onSettled 내부에서 예외가 나면 최종 Promise를 그 에러로 거부한다', async () => {
        const settledErr = new Error('settled boom');

        await expect(
          asyncWave([10, add10], {
            onSettled: async () => {
              throw settledErr;
            },
          }),
        ).rejects.toBe(settledErr);
      });
    });
  });

  describe('에러 전파 및 무결성', () => {
    test('초기·중간·마지막 어느 단계에서 실패하든 후속 단계를 즉시 건너뛴다', async () => {
      const step1 = vi.fn(add10);
      const step2 = vi.fn(add20);
      const onSuccess = vi.fn();
      const onError = vi.fn();

      // 0번 단계에서 동기 예외 발생
      await asyncWave(
        [
          () => {
            throw new Error('step0');
          },
          step1,
          step2,
        ],
        { onSuccess, onError },
      );
      expect(step1).not.toHaveBeenCalled();
      expect(step2).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 0,
      });

      // 중간 단계에서 비동기 거부 발생
      await asyncWave(
        [
          10,
          async () => {
            throw new Error('step1');
          },
          step2,
        ],
        { onSuccess, onError },
      );
      expect(step2).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 1,
      });

      // 마지막 단계에서 예외 발생
      await asyncWave(
        [
          10,
          step1,
          () => {
            throw new Error('step2');
          },
        ],
        { onSuccess, onError },
      );
      expect(step1).toHaveBeenCalledTimes(1);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 2,
      });
    });

    test('커스텀 Error 서브클래스와 stack, cause, 추가 속성을 그대로 보존한다', async () => {
      class HttpDomainError extends Error {
        readonly status: number;
        readonly code: string;
        readonly cause?: unknown;

        constructor(
          message: string,
          status: number,
          code: string,
          options?: { cause?: unknown },
        ) {
          super(message);
          this.name = 'HttpDomainError';
          this.status = status;
          this.code = code;
          this.cause = options?.cause;
        }
      }

      const rootCause = new Error('socket hang up');
      const domainError = new HttpDomainError(
        'Request failed with status code 403',
        403,
        'FORBIDDEN',
        { cause: rootCause },
      );

      let capturedError: unknown;
      await expect(
        asyncWave(
          [
            10,
            async () => {
              throw domainError;
            },
          ],
          {
            onError: (err) => {
              capturedError = err;
              throw err;
            },
          },
        ),
      ).rejects.toBe(domainError);

      expect(capturedError).toBe(domainError);
      expect(capturedError).toBeInstanceOf(HttpDomainError);
      if (capturedError instanceof HttpDomainError) {
        expect(capturedError.status).toBe(403);
        expect(capturedError.code).toBe('FORBIDDEN');
        expect(capturedError.cause).toBe(rootCause);
        expect(capturedError.stack).toBe(domainError.stack);
      }
    });

    test('Error 인스턴스가 아닌 예외 값도 변형 없이 그대로 전달한다', async () => {
      const nonErrors: unknown[] = [
        'string error',
        null,
        undefined,
        0,
        { code: 500, detail: 'server error' },
      ];

      for (const value of nonErrors) {
        const onError = vi.fn();
        await asyncWave(
          [
            10,
            () => {
              throw value;
            },
          ],
          { onError },
        );
        expect(onError).toHaveBeenCalledWith(value, {
          phase: 'pipeline',
          stepIndex: 1,
        });
      }
    });
  });

  describe('데이터 참조 무결성', () => {
    test('내장 특수 객체, 클래스 인스턴스, 순환 참조 객체를 복제 없이 원본 그대로 유지한다', async () => {
      class UserModel {
        constructor(public readonly name: string) {}
        greet() {
          return `Hello, ${this.name}`;
        }
      }

      const date = new Date('2026-01-01T00:00:00.000Z');
      const regex = /async-wave/gi;
      const map = new Map([['k', 1]]);
      const set = new Set([1, 2, 3]);
      const bytes = new Uint8Array([1, 2, 3]);
      const returnedError = new Error('just a value');
      const model = new UserModel('Alice');
      const circular: { name: string; self?: unknown } = { name: 'loop' };
      circular.self = circular;

      expect(await asyncWave([date])).toBe(date);
      expect(await asyncWave([regex])).toBe(regex);
      expect(await asyncWave([map])).toBe(map);
      expect(await asyncWave([set])).toBe(set);
      expect(await asyncWave([bytes])).toBe(bytes);
      expect(await asyncWave([returnedError])).toBe(returnedError);

      const outModel = await asyncWave([model, (m) => m]);
      expect(outModel).toBe(model);
      expect(outModel).toBeInstanceOf(UserModel);
      expect(outModel.greet()).toBe('Hello, Alice');

      const outCircular = await asyncWave([circular]);
      expect(outCircular).toBe(circular);
      expect(outCircular.self).toBe(circular);
    });
  });

  describe('실전 비동기 시나리오', () => {
    interface UserRecord {
      id: number;
      name: string;
    }

    interface ApiResponse {
      total: number;
      payload: UserRecord[];
    }

    class ApiError extends Error {
      constructor(
        message: string,
        public readonly status: number,
      ) {
        super(message);
        this.name = 'ApiError';
      }
    }

    const fetchUsers = async (shouldFail = false): Promise<ApiResponse> => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (shouldFail) {
        throw new ApiError('Request failed with status code 403', 403);
      }
      return {
        total: 3,
        payload: [
          { id: 1, name: 'Alice' },
          { id: 2, name: 'Bob' },
          { id: 3, name: 'Charlie' },
        ],
      };
    };

    test('로딩 시작, 데이터 가공, 로딩 종료 흐름이 순서대로 동작한다', async () => {
      const startLoading = vi.fn();
      const endLoading = vi.fn();
      const onSuccess = vi.fn();

      const filterById =
        (targetId: number) =>
        ({ payload }: ApiResponse) =>
          payload.filter((user) => user.id === targetId);

      const result = await asyncWave([() => fetchUsers(false), filterById(2)], {
        onBefore: async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          startLoading();
          expect(onSuccess).not.toHaveBeenCalled();
        },
        onSuccess: (users) => {
          onSuccess(users);
          expect(startLoading).toHaveBeenCalledTimes(1);
          expect(endLoading).not.toHaveBeenCalled();
        },
        onSettled: (data, error) => {
          expect(error).toBeUndefined();
          expect(data).toEqual([{ id: 2, name: 'Bob' }]);
          endLoading();
        },
      });

      expect(result).toEqual([{ id: 2, name: 'Bob' }]);
      expect(startLoading).toHaveBeenCalledTimes(1);
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(endLoading).toHaveBeenCalledTimes(1);
    });

    test('403 API 에러의 상태 코드를 보존하고 정리 작업을 실행한다', async () => {
      const endLoading = vi.fn();
      const onError = vi.fn();

      await asyncWave([() => fetchUsers(true), (res) => res.payload], {
        onError,
        onSettled: endLoading,
      });

      expect(onError).toHaveBeenCalledTimes(1);
      const [err, ctx] = onError.mock.calls[0] ?? [];
      expect(err).toBeInstanceOf(ApiError);
      if (err instanceof ApiError) {
        expect(err.status).toBe(403);
        expect(err.message).toContain('403');
      }
      expect(ctx).toEqual({ phase: 'pipeline', stepIndex: 0 });
      expect(endLoading).toHaveBeenCalledTimes(1);
    });

    test('onBefore 인증 단계가 실패하면 본 API 요청을 호출하지 않는다', async () => {
      const apiCall = vi.fn(() => fetchUsers(false));
      const onError = vi.fn();
      const onSettled = vi.fn();

      await asyncWave([apiCall, (res) => res.total], {
        onBefore: async () => {
          throw new ApiError('Unauthorized log write', 401);
        },
        onError,
        onSettled,
      });

      expect(apiCall).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(expect.any(ApiError), {
        phase: 'before',
      });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });
  });

  describe('진단 컨텍스트 (stepName)', () => {
    test('기명 함수가 0번 또는 중간 단계에서 실패하면 onError 컨텍스트에 stepName을 담는다', async () => {
      const onError = vi.fn();

      function loadInitialUser(): number {
        throw new Error('초기 조회 실패');
      }

      await asyncWave([loadInitialUser, add10], { onError });
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 0,
        stepName: 'loadInitialUser',
      });

      const uploadToS3 = async () => {
        throw new Error('업로드 실패');
      };

      await asyncWave([10, add10, uploadToS3], { onError });
      expect(onError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 2,
        stepName: 'uploadToS3',
      });
    });

    test('익명 함수나 기명 함수가 아닌 단계가 실패하면 stepName을 생략한다', async () => {
      const onError = vi.fn();

      await asyncWave(
        [
          10,
          () => {
            throw new Error('익명 단계 실패');
          },
        ],
        { onError },
      );

      expect(onError).toHaveBeenCalledWith(expect.any(Error), {
        phase: 'pipeline',
        stepIndex: 1,
      });
      expect('stepName' in (onError.mock.calls[0]?.[1] ?? {})).toBe(false);
    });
  });

  describe('요청 취소 (signal)', () => {
    test('이미 취소된 signal을 넘기면 onBefore와 파이프라인을 실행하지 않고 즉시 거부한다', async () => {
      const controller = new AbortController();
      controller.abort();

      const onBefore = vi.fn();
      const step0 = vi.fn();
      const onSuccess = vi.fn();
      const onError = vi.fn();
      const onSettled = vi.fn();

      await asyncWave([step0, add10], {
        signal: controller.signal,
        onBefore,
        onSuccess,
        onError,
        onSettled,
      });

      expect(onBefore).not.toHaveBeenCalled();
      expect(step0).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[1]).toEqual({ phase: 'before' });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    test('실행 도중 abort가 호출되면 대기하지 않고 즉시 중단하며 후속 단계를 건너뛴다', async () => {
      const unhandledHandler = vi.fn();
      process.on('unhandledRejection', unhandledHandler);

      try {
        const controller = new AbortController();
        const trailingStep = vi.fn();
        const onSuccess = vi.fn();
        const onError = vi.fn();
        const onSettled = vi.fn();

        const slowUpload = () =>
          new Promise<number>((_resolve, reject) => {
            setTimeout(() => reject(new Error('느린 작업 뒤늦은 거부')), 40);
          });

        const promise = asyncWave([10, slowUpload, trailingStep], {
          signal: controller.signal,
          onSuccess,
          onError,
          onSettled,
        });

        setTimeout(() => {
          controller.abort();
        }, 10);

        await promise;

        expect(trailingStep).not.toHaveBeenCalled();
        expect(onSuccess).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
        expect(onError.mock.calls[0]?.[0]).toMatchObject({
          name: 'AbortError',
        });
        expect(onError.mock.calls[0]?.[1]).toEqual({
          phase: 'pipeline',
          stepIndex: 1,
          stepName: 'slowUpload',
        });
        expect(onSettled).toHaveBeenCalledTimes(1);

        // 느린 Promise가 뒤늦게 거부되어도 unhandledRejection이 발생하지 않아야 한다
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(unhandledHandler).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandledHandler);
      }
    });

    test('abort에 전달한 커스텀 사유를 그대로 전파한다', async () => {
      const controller = new AbortController();
      const customReason = new Error('사용자가 업로드를 취소했습니다');

      const slowTask = () =>
        new Promise((resolve) => setTimeout(() => resolve(1), 50));

      const promise = asyncWave([slowTask], {
        signal: controller.signal,
      });

      setTimeout(() => controller.abort(customReason), 5);

      await expect(promise).rejects.toBe(customReason);
    });

    test('reason이 undefined인 커스텀 signal에서도 기본 AbortError로 거부하고 완료 시 리스너를 정리한다', async () => {
      let aborted = false;
      let listener: (() => void) | undefined;
      const removeEventListener = vi.fn(() => {
        listener = undefined;
      });

      const customSignal = {
        get aborted() {
          return aborted;
        },
        reason: undefined,
        addEventListener: vi.fn((_type: string, cb: () => void) => {
          listener = cb;
        }),
        removeEventListener,
      } as unknown as AbortSignal;

      // 정상 완료 시 리스너를 제거하는지 확인한다
      await expect(
        asyncWave([10, add10], { signal: customSignal }),
      ).resolves.toBe(20);
      expect(removeEventListener).toHaveBeenCalledTimes(1);

      // 실행 도중 중복 abort 이벤트가 발생해도 한 번만 취소 처리한다
      const promise = asyncWave(
        [
          () =>
            new Promise((resolve) => {
              setTimeout(() => resolve(1), 50);
            }),
        ],
        { signal: customSignal },
      );

      setTimeout(() => {
        aborted = true;
        listener?.();
        listener?.();
      }, 5);

      await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    });

    test('동기 단계 안에서 abort가 호출되거나 직후 마이크로태스크에서 취소되어도 중단한다', async () => {
      const controller1 = new AbortController();
      await expect(
        asyncWave(
          [
            10,
            (n: number) => {
              controller1.abort(new Error('동기 단계 내 취소'));
              return n + 1;
            },
          ],
          { signal: controller1.signal },
        ),
      ).rejects.toThrow('동기 단계 내 취소');

      const controller2 = new AbortController();
      await expect(
        asyncWave(
          [
            10,
            (n: number) => {
              queueMicrotask(() =>
                controller2.abort(new Error('마이크로태스크 취소')),
              );
              return n + 1;
            },
          ],
          { signal: controller2.signal },
        ),
      ).rejects.toThrow('마이크로태스크 취소');
    });

    test('signal 옵션이 있어도 콜백에는 이전 단계 결과 1개만 전달한다', async () => {
      const controller = new AbortController();
      const step = vi.fn((n: number) => n + 1);

      await expect(
        asyncWave(['42', Number.parseInt], { signal: controller.signal }),
      ).resolves.toBe(42);

      await expect(
        asyncWave([10, step], { signal: controller.signal }),
      ).resolves.toBe(11);
      expect(step.mock.calls[0]).toEqual([10]);
    });
  });

  describe('타임아웃 (timeout)', () => {
    test('제한 시간 안에 끝나면 정상 결과를 반환한다', async () => {
      const result = await asyncWave(
        [
          10,
          async (n) => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return n + 5;
          },
        ],
        { timeout: 100 },
      );

      expect(result).toBe(15);
    });

    test('제한 시간을 넘기면 TimeoutError로 중단하고 후속 단계를 건너뛴다', async () => {
      const trailingStep = vi.fn();
      const onError = vi.fn();
      const onSettled = vi.fn();

      await asyncWave(
        [
          10,
          async function slowStep(n: number) {
            await new Promise((resolve) => setTimeout(resolve, 60));
            return n + 1;
          },
          trailingStep,
        ],
        {
          timeout: 15,
          onError,
          onSettled,
        },
      );

      expect(trailingStep).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
      expect(onError.mock.calls[0]?.[0]).toMatchObject({
        name: 'TimeoutError',
      });
      expect(onError.mock.calls[0]?.[1]).toEqual({
        phase: 'pipeline',
        stepIndex: 1,
        stepName: 'slowStep',
      });
      expect(onSettled).toHaveBeenCalledTimes(1);
    });

    test('timeout이 0, 음수, NaN, Infinity면 RangeError로 거부한다', async () => {
      const onBefore = vi.fn();

      for (const invalid of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
        await expect(
          asyncWave([10, add10], { timeout: invalid, onBefore }),
        ).rejects.toThrow(RangeError);
      }

      expect(onBefore).not.toHaveBeenCalled();
    });

    test('signal과 timeout을 함께 쓰면 먼저 발동한 사유로 중단한다', async () => {
      const controller = new AbortController();
      const cancelReason = new Error('수동 취소 우선');

      const slowTask = () =>
        new Promise((resolve) => setTimeout(() => resolve(1), 80));

      const abortedFirst = asyncWave([slowTask], {
        signal: controller.signal,
        timeout: 60,
      });
      setTimeout(() => controller.abort(cancelReason), 10);
      await expect(abortedFirst).rejects.toBe(cancelReason);

      const controller2 = new AbortController();
      const timedOutFirst = asyncWave([slowTask], {
        signal: controller2.signal,
        timeout: 10,
      });
      await expect(timedOutFirst).rejects.toMatchObject({
        name: 'TimeoutError',
      });
    });
  });

  describe('v2.1.0 확장 제어 (onBefore 동기 진입, onSuccess 재검사, onAbort)', () => {
    test('마지막 단계가 완료 직전 마이크로태스크에서 abort를 호출하면 onSuccess를 건너뛰고 onAbort를 실행한다', async () => {
      const controller = new AbortController();
      const onSuccess = vi.fn();
      const onError = vi.fn();
      const onAbort = vi.fn();
      const onSettled = vi.fn();

      const result = await asyncWave(
        [
          () => {
            Promise.resolve()
              .then(() => Promise.resolve())
              .then(() => controller.abort('late-abort'));
            return 'ok';
          },
        ],
        {
          signal: controller.signal,
          onSuccess,
          onError,
          onAbort,
          onSettled,
        },
      );

      expect(result).toBeUndefined();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(onAbort).toHaveBeenCalledTimes(1);
      expect(onAbort).toHaveBeenCalledWith('late-abort', {
        phase: 'pipeline',
        stepIndex: 0,
      });
      expect(onSettled).toHaveBeenCalledWith(undefined, 'late-abort');
    });

    test('빈 배열 파이프라인도 호출 직후 동기 abort 시 onSuccess를 호출하지 않고 onAbort를 실행한다', async () => {
      const controller = new AbortController();
      const onSuccess = vi.fn();
      const onError = vi.fn();
      const onAbort = vi.fn();
      const onSettled = vi.fn();

      const promise = asyncWave([], {
        signal: controller.signal,
        onSuccess,
        onError,
        onAbort,
        onSettled,
      });
      controller.abort('empty-abort');

      await expect(promise).resolves.toBeUndefined();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(onAbort).toHaveBeenCalledWith('empty-abort', { phase: 'before' });
      expect(onSettled).toHaveBeenCalledWith(undefined, 'empty-abort');
    });

    test('같은 틱 중복 호출 시 onBefore의 재진입 가드가 두 번째 실행을 차단한다', async () => {
      let busy = false;
      const step = vi.fn(() => 'done');

      const trigger = () => {
        if (busy) return undefined;
        return asyncWave([step], {
          onBefore: () => {
            busy = true;
          },
          onSettled: () => {
            busy = false;
          },
        });
      };

      const p1 = trigger();
      const p2 = trigger();

      expect(p1).toBeInstanceOf(Promise);
      expect(p2).toBeUndefined();
      await expect(p1).resolves.toBe('done');
      expect(step).toHaveBeenCalledTimes(1);
    });

    test('이벤트 핸들러 내 동기 상태 변경과 onBefore가 같은 동기 턴에서 실행된다', async () => {
      const log: string[] = [];

      const handleClick = () => {
        log.push('handler:start');
        const p = asyncWave([() => log.push('pipeline')], {
          onBefore: () => {
            log.push('onBefore');
          },
        });
        log.push('handler:end');
        return p;
      };

      const promise = handleClick();
      expect(log).toEqual(['handler:start', 'onBefore', 'handler:end']);
      await promise;
      expect(log).toEqual([
        'handler:start',
        'onBefore',
        'handler:end',
        'pipeline',
      ]);
    });

    test('onBefore가 boolean 같은 truthy 원시값을 반환해도 불필요한 Promise 래핑 없이 실행된다', async () => {
      let flag = false;
      const order: string[] = [];

      const p = asyncWave(
        [
          () => {
            order.push('step0');
            return 1;
          },
        ],
        {
          onBefore: (() => (flag = true)) as unknown as () => void,
        },
      );

      Promise.resolve().then(() => {
        order.push('microtask1');
      });

      expect(flag).toBe(true);
      await p;
      expect(order).toEqual(['step0', 'microtask1']);
    });

    test('비동기 onBefore가 즉시 거부된 Promise를 반환해도 unhandledRejection이 발생하지 않는다', async () => {
      const unhandledHandler = vi.fn();
      process.on('unhandledRejection', unhandledHandler);

      try {
        const boom = new Error('immediate reject');
        const onError = vi.fn(() => 'recovered');

        await expect(
          asyncWave([10], {
            onBefore: () => Promise.reject(boom),
            onError,
          }),
        ).resolves.toBe('recovered');

        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(onError).toHaveBeenCalledWith(boom, { phase: 'before' });
        expect(unhandledHandler).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandledHandler);
      }
    });

    test('onBefore가 동기 예외를 던지면 signal 리스너와 timeout 타이머를 즉시 정리하고 onError/onSettled는 비동기로 실행한다', async () => {
      const controller = new AbortController();
      const addSpy = vi.spyOn(controller.signal, 'addEventListener');
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
      const events: string[] = [];
      const syncErr = new Error('before boom');

      const promise = asyncWave([10], {
        signal: controller.signal,
        timeout: 500,
        onBefore: () => {
          throw syncErr;
        },
        onError: (err, ctx) => {
          events.push(`onError:${ctx.phase}:${(err as Error).message}`);
          return 'fallback';
        },
        onSettled: () => {
          events.push('onSettled');
        },
      });
      events.push('after-call');

      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(events).toEqual(['after-call']);

      await expect(promise).resolves.toBe('fallback');
      expect(events).toEqual([
        'after-call',
        'onError:before:before boom',
        'onSettled',
      ]);
    });

    test('const p = asyncWave(...); activeRef.current = p 토큰 패턴이 onSuccess/onAbort/onSettled에서 동작한다', async () => {
      const activeRef: { current: Promise<unknown> | null } = { current: null };
      const controller = new AbortController();
      let matchedInSuccess = false;
      let matchedInSettled = false;

      const p1 = asyncWave([42], {
        onSuccess: () => {
          matchedInSuccess = activeRef.current === p1;
        },
        onSettled: () => {
          matchedInSettled = activeRef.current === p1;
        },
      });
      activeRef.current = p1;
      await p1;
      expect(matchedInSuccess).toBe(true);
      expect(matchedInSettled).toBe(true);

      let matchedInAbort = false;
      const p2 = asyncWave([() => new Promise((r) => setTimeout(r, 50))], {
        signal: controller.signal,
        onAbort: () => {
          matchedInAbort = activeRef.current === p2;
        },
      });
      activeRef.current = p2;
      controller.abort('cancel');
      await p2;
      expect(matchedInAbort).toBe(true);
    });

    test('useFakeTimers 환경에서 동기 advanceTimersByTime으로 timeout이 발동한다', async () => {
      vi.useFakeTimers();
      try {
        const onError = vi.fn((_err?: unknown) => 'timed-out');
        const onAbort = vi.fn();

        const promise = asyncWave(
          [
            () =>
              new Promise((resolve) => {
                setTimeout(() => resolve('slow'), 2000);
              }),
          ],
          {
            timeout: 1000,
            onError,
            onAbort,
          },
        );

        vi.advanceTimersByTime(1000);
        await expect(promise).resolves.toBe('timed-out');
        expect(onAbort).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError.mock.calls[0]?.[0]).toMatchObject({
          name: 'TimeoutError',
        });
      } finally {
        vi.useRealTimers();
      }
    });

    test('기본 abort()와 커스텀 객체 reason 모두 onAbort로 라우팅되고 반환값을 무시한 채 undefined로 흡수된다', async () => {
      const c1 = new AbortController();
      const onError = vi.fn();
      const onSettled1 = vi.fn();

      const p1 = asyncWave([() => new Promise((r) => setTimeout(r, 50))], {
        signal: c1.signal,
        onError,
        onAbort: (() => 'should-be-ignored') as unknown as () => void,
        onSettled: onSettled1,
      });
      setTimeout(() => c1.abort(), 5);

      await expect(p1).resolves.toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
      expect(onSettled1).toHaveBeenCalledTimes(1);
      expect(onSettled1.mock.calls[0]?.[0]).toBeUndefined();
      expect(onSettled1.mock.calls[0]?.[1]).toMatchObject({
        name: 'AbortError',
      });

      const c2 = new AbortController();
      const customReason = { code: 'SUPERSEDED' };
      const onAbort2 = vi.fn();
      const onSettled2 = vi.fn();

      const p2 = asyncWave([() => new Promise((r) => setTimeout(r, 50))], {
        signal: c2.signal,
        onError,
        onAbort: onAbort2,
        onSettled: onSettled2,
      });
      setTimeout(() => c2.abort(customReason), 5);

      await expect(p2).resolves.toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
      expect(onAbort2).toHaveBeenCalledWith(customReason, {
        phase: 'pipeline',
        stepIndex: 0,
      });
      expect(onSettled2).toHaveBeenCalledWith(undefined, customReason);
    });

    test('이미 aborted된 signal은 onBefore를 건너뛰고 onAbort({ phase: before }) 후 undefined로 이행한다', async () => {
      const controller = new AbortController();
      controller.abort('already-aborted');
      const onBefore = vi.fn();
      const onError = vi.fn();
      const onAbort = vi.fn();
      const onSettled = vi.fn();

      await expect(
        asyncWave([10], {
          signal: controller.signal,
          onBefore,
          onError,
          onAbort,
          onSettled,
        }),
      ).resolves.toBeUndefined();

      expect(onBefore).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
      expect(onAbort).toHaveBeenCalledWith('already-aborted', {
        phase: 'before',
      });
      expect(onSettled).toHaveBeenCalledWith(undefined, 'already-aborted');
    });

    test('timeout 만료는 onAbort가 아니라 onError로 라우팅된다', async () => {
      const controller = new AbortController();
      const onAbort = vi.fn();
      const onError = vi.fn((_err?: unknown) => 'fallback');

      await expect(
        asyncWave([() => new Promise((r) => setTimeout(r, 60))], {
          signal: controller.signal,
          timeout: 15,
          onAbort,
          onError,
        }),
      ).resolves.toBe('fallback');

      expect(onAbort).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toMatchObject({
        name: 'TimeoutError',
      });
    });

    test('onAbort 내부에서 예외를 다시 던지면 해당 에러로 거부하고 onSettled에 전달한다', async () => {
      const controller = new AbortController();
      const rethrown = new Error('abort rethrow');
      const onSettled = vi.fn();

      const p = asyncWave([() => new Promise((r) => setTimeout(r, 50))], {
        signal: controller.signal,
        onAbort: () => {
          throw rethrown;
        },
        onSettled,
      });
      setTimeout(() => controller.abort('cancelled'), 5);

      await expect(p).rejects.toBe(rethrown);
      expect(onSettled).toHaveBeenCalledWith(undefined, rethrown);
    });

    test('같은 틱에서 네트워크 오류와 signal.abort()가 겹치면 signal 취소 사유로 onAbort에 라우팅한다', async () => {
      const controller = new AbortController();
      const onError = vi.fn();
      const onAbort = vi.fn();

      await expect(
        asyncWave(
          [
            () => {
              controller.abort('cancelled');
              throw new Error('network error after abort');
            },
          ],
          {
            signal: controller.signal,
            onError,
            onAbort,
          },
        ),
      ).resolves.toBeUndefined();

      expect(onError).not.toHaveBeenCalled();
      expect(onAbort).toHaveBeenCalledWith('cancelled', {
        phase: 'pipeline',
        stepIndex: 0,
      });
    });

    test('onAbort를 생략하면 v2.0과 동일하게 onError로 폴백한다', async () => {
      const controller = new AbortController();
      const onError = vi.fn(() => 'v2-compat');

      const p = asyncWave([() => new Promise((r) => setTimeout(r, 50))], {
        signal: controller.signal,
        onError,
      });
      setTimeout(() => controller.abort('legacy-abort'), 5);

      await expect(p).resolves.toBe('v2-compat');
      expect(onError).toHaveBeenCalledWith('legacy-abort', {
        phase: 'pipeline',
        stepIndex: 0,
      });
    });

    test('timeout 발동 직후 catch 실행 전에 controller.abort()가 호출되면 onError 대신 onAbort로 라우팅한다', async () => {
      vi.useFakeTimers();
      try {
        const controller = new AbortController();
        const onError = vi.fn();
        const onAbort = vi.fn();
        const onSettled = vi.fn();

        const p = asyncWave([() => new Promise((r) => setTimeout(r, 200))], {
          signal: controller.signal,
          timeout: 50,
          onError,
          onAbort,
          onSettled,
        });

        await Promise.resolve();
        vi.advanceTimersByTime(50);
        controller.abort('superseded-after-timeout');

        await expect(p).resolves.toBeUndefined();
        expect(onError).not.toHaveBeenCalled();
        expect(onAbort).toHaveBeenCalledWith('superseded-after-timeout', {
          phase: 'pipeline',
          stepIndex: 0,
        });
        expect(onSettled).toHaveBeenCalledWith(
          undefined,
          'superseded-after-timeout',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    test('onBefore 동기 예외 직후 같은 틱에서 controller.abort()가 호출되면 onError 대신 onAbort로 라우팅한다', async () => {
      const controller = new AbortController();
      const onError = vi.fn();
      const onAbort = vi.fn();
      const onSettled = vi.fn();

      const p = asyncWave([10], {
        signal: controller.signal,
        onBefore: () => {
          throw new Error('sync before failure');
        },
        onError,
        onAbort,
        onSettled,
      });
      controller.abort('superseded-after-sync-throw');

      await expect(p).resolves.toBeUndefined();
      expect(onError).not.toHaveBeenCalled();
      expect(onAbort).toHaveBeenCalledWith('superseded-after-sync-throw', {
        phase: 'before',
      });
      expect(onSettled).toHaveBeenCalledWith(
        undefined,
        'superseded-after-sync-throw',
      );
    });

    test('이미 aborted된 signal이어도 TypeError·RangeError 같은 입력 검증 실패는 onAbort로 삼키지 않는다', async () => {
      const controller = new AbortController();
      controller.abort('already-aborted');

      const onAbort = vi.fn();
      const onError = vi.fn((_err?: unknown) => 'validation-handled');

      await expect(
        asyncWave(
          // @ts-expect-error 런타임 가드 검증용 잘못된 입력
          'not-an-array',
          {
            signal: controller.signal,
            onAbort,
            onError,
          },
        ),
      ).resolves.toBe('validation-handled');

      expect(onAbort).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(TypeError);

      await expect(
        asyncWave([10], {
          signal: controller.signal,
          timeout: -1,
          onAbort,
        }),
      ).rejects.toThrow(RangeError);
      expect(onAbort).not.toHaveBeenCalled();
    });
  });

  describe('실전 연속 검색·취소 시나리오', () => {
    type ApiResult<T> =
      | { success: true; payload: T }
      | { success: false; error: Error };

    function createSearchController() {
      const controllerRef: { current: AbortController | null } = {
        current: null,
      };
      const state = {
        isSearching: false,
        items: [] as string[],
        hasSearched: false,
        abortedSockets: [] as string[],
      };

      const fetchMaterialsApi = (
        query: string,
        delayMs: number,
        { signal }: { signal: AbortSignal },
      ) =>
        new Promise<ApiResult<{ items: string[] }>>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve({
              success: true,
              payload: { items: [`${query}-1`, `${query}-2`] },
            });
          }, delayMs);

          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              state.abortedSockets.push(query);
              const err = new Error(`Aborted ${query}`);
              err.name = 'AbortError';
              reject(err);
            },
            { once: true },
          );
        });

      const stepUnwrapResult = (res: ApiResult<{ items: string[] }>) => {
        if (!res.success) throw res.error;
        return res.payload.items;
      };

      const stepMapCandidates = (items: string[]) =>
        items.map((item) => item.toUpperCase());

      const search = (query: string, delayMs: number, timeoutMs = 500) => {
        controllerRef.current?.abort();
        const controller = new AbortController();
        controllerRef.current = controller;

        return asyncWave(
          [
            () =>
              fetchMaterialsApi(query, delayMs, { signal: controller.signal }),
            stepUnwrapResult,
            stepMapCandidates,
          ],
          {
            signal: controller.signal,
            timeout: timeoutMs,
            onBefore: () => {
              state.isSearching = true;
            },
            onSuccess: (mappedItems) => {
              state.items = mappedItems;
              state.hasSearched = true;
            },
            onError: () => {
              state.items = [];
              state.hasSearched = true;
            },
            onAbort: () => {},
            onSettled: (_data, error) => {
              if (error) controller.abort();
              if (controllerRef.current !== controller) return;
              controllerRef.current = null;
              state.isSearching = false;
            },
          },
        );
      };

      return { state, controllerRef, search };
    }

    test('빠른 연속 검색 전환 시 이전 요청이 최신 결과를 덮어쓰지 않고 로딩이 유지된다', async () => {
      const { state, controllerRef, search } = createSearchController();

      const pA = search('alpha', 60);
      expect(state.isSearching).toBe(true);

      await new Promise((r) => setTimeout(r, 10));
      const pB = search('beta', 15);
      expect(state.isSearching).toBe(true);

      await Promise.all([pA, pB]);

      expect(state.abortedSockets).toEqual(['alpha']);
      expect(state.items).toEqual(['BETA-1', 'BETA-2']);
      expect(state.hasSearched).toBe(true);
      expect(state.isSearching).toBe(false);
      expect(controllerRef.current).toBeNull();
    });

    test('타임아웃 발생 시 onError로 빈 복구하고 onSettled의 controller.abort()로 소켓까지 정리한다', async () => {
      const { state, controllerRef, search } = createSearchController();

      await search('slow', 100, 15);

      expect(state.abortedSockets).toEqual(['slow']);
      expect(state.items).toEqual([]);
      expect(state.hasSearched).toBe(true);
      expect(state.isSearching).toBe(false);
      expect(controllerRef.current).toBeNull();
    });

    test('단독 취소(즉시·진행 중) 시 unhandledRejection 없이 소켓과 로딩 상태를 정리한다', async () => {
      const unhandledHandler = vi.fn();
      process.on('unhandledRejection', unhandledHandler);

      try {
        const { state, controllerRef, search } = createSearchController();

        const immediate = search('instant-close', 60);
        expect(state.isSearching).toBe(true);
        controllerRef.current?.abort('modal-closed');
        await immediate;

        expect(state.abortedSockets).toEqual([]);
        expect(state.isSearching).toBe(false);
        expect(controllerRef.current).toBeNull();

        const inFlight = search('modal', 60);
        expect(state.isSearching).toBe(true);

        await new Promise((r) => setTimeout(r, 10));
        controllerRef.current?.abort('modal-closed');
        await inFlight;

        expect(state.abortedSockets).toEqual(['modal']);
        expect(state.hasSearched).toBe(false);
        expect(state.isSearching).toBe(false);
        expect(controllerRef.current).toBeNull();
        expect(unhandledHandler).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandledHandler);
      }
    });
  });
});
