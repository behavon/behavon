# Model의 구조를 View의 구조에 종속시키지 마라

[English](./why-model-architecture-should-be-independent-of-view-hierarchy.md) | 한국어

## 내가 Behavon을 만든 배경

나는 C++ 애플리케이션 개발자로 시작했다. 여러 규모의 시스템을 개발하면서 다양한 설계 방법과 프로그래밍 패러다임을 경험했다.

그 과정에서 내 소프트웨어 설계 방식에 영향을 준 세 가지 개념이 있다.

MVC, Qt의 Signal-Slot, 그리고 React의 Hooks다.

MVC는 시스템의 책임을 분리하는 방법을 알려주었다. Qt의 Signal-Slot은 독립적인 객체들을 연결하는 방법을 알려주었다. Hooks는 하나의 주체 내부에서 관심사 분리와 정보 응집성을 함께 달성하는 방법을 보여주었다.

React의 클래스 컴포넌트 시절부터 나는 별도의 Model 라이브러리를 만들어 사용했다.

첫 번째 라이브러리는 Qt의 Signal-Slot에서 영감을 받아 JavaScript로 구현한 Model과 Service, View 상속 구조였다. 두 번째 라이브러리는 기존 구조의 보일러플레이트를 줄인 버전이었다. 세 번째 라이브러리에서는 Hooks를 도입했지만 사용상의 어려움이 있었다.

이후 Recoil과 Zustand를 사용했고, 내가 필요로 하는 설계 체계를 다시 구현했다.

Behavon은 네 번째 라이브러리다.

이 글에서는 Behavon을 사용하는 개발자들에게 한 가지 아키텍처 원칙을 설명하고자 한다.

Model의 구성 구조를 View의 구성 구조에 종속시키지 마라.

## 1. MVC와 관심사 분리

MVC(Model-View-Controller)는 1970년대 후반 Trygve Reenskaug가 제안한 아키텍처 패턴이다.

1979년의 문서 [Models–Views–Controllers](https://doi.org/10.5281/zenodo.3676092)에서 Model은 지식을 표현하고, View는 Model을 시각적으로 표현하는 역할을 담당한다.

Reenskaug는 View를 Model의 특정 속성을 강조하고 다른 속성을 감추는 표현 필터(Presentation Filter)로 설명했다.

View의 역할은 Model의 모든 정보를 전달받는 것이 아니라 표현에 필요한 정보를 얻는 것이다.

이후 MVP, MVVM, MVA 등의 아키텍처가 등장했다. 이들 아키텍처는 Model과 View 사이의 관계를 구성하는 방법에서 차이가 있지만, 도메인과 표현 영역을 분리한다는 원칙을 공유한다.

이는 소프트웨어공학의 [관심사 분리(Separation of Concerns)](https://en.wikipedia.org/wiki/Separation_of_concerns)와 연결된다.

React의 선언적 렌더링, 함수형 프로그래밍, 단방향 데이터 흐름은 이러한 원칙과 배타적인 관계에 있지 않다.

렌더링 방법, 데이터 흐름, 시스템의 책임 분리는 서로 다른 설계 문제다.

Behavon은 특정 MVC 구현을 강제하지 않는다. Model과 View를 독립적으로 구성하고 그 관계를 설계할 수 있는 기반을 제공한다.

## 2. 컴포넌트 트리와 Model의 구성 구조

React 애플리케이션에서 사용되는 상태관리 방식 중 하나는 최상위 컴포넌트에서 상태를 관리하고 Context나 Props를 통해 하위 컴포넌트에 전달하는 것이다.

Behavon에서도 하나의 Model을 생성하고 최상위 컴포넌트에서 공유한 뒤 하위 컴포넌트에 전달하는 구조를 만들 수 있다.

나는 이러한 구조를 권장하지 않는다.

```mermaid
flowchart TD
  App[Application Model] --> Root[Root View]
  Root --> A[View A]
  Root --> B[View B]
  A --> C[View C]
  B --> D[View D]
```

이 구조에서 컴포넌트 트리는 화면의 구성 구조이자 Model의 배포 구조가 된다.

View의 계층은 화면의 포함 관계를 나타낸다. Model의 구성 관계는 애플리케이션의 문제 영역에 존재하는 상태와 행동의 관계를 나타낸다.

두 관계가 일치해야 할 이유는 없다.

하나의 화면에 사용자 정보, 주문 목록, 상품 검색, 알림, 네트워크 연결 상태가 표시된다고 가정하자.

이 정보들이 같은 화면에 존재한다는 사실은 이들이 하나의 Model에 속해야 한다는 근거가 아니다. 서로 다른 화면에 표시된다는 사실도 서로 다른 Model에 속해야 한다는 근거가 아니다.

Model은 애플리케이션이 해결하려는 문제를 기준으로 구성해야 한다.

View는 해당 문제와 그 결과를 사용자에게 표현하는 방법을 기준으로 구성해야 한다.

두 구조는 서로 다른 책임을 가지며 변경의 원인도 다르다.

## 3. 모듈 분해와 정보 은닉

David L. Parnas는 1972년 발표한 논문 [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623)에서 모듈화의 효과가 시스템을 분해하는 기준에 따라 달라진다는 점을 설명했다.

프로그램을 여러 모듈로 나누는 행위가 모듈화의 목적은 아니다.

Parnas가 제시한 분해 기준은 변경될 가능성이 있는 설계 결정을 모듈 내부에 감추고 다른 모듈이 해당 결정에 의존하지 않도록 하는 것이다.

이는 [정보 은닉(Information Hiding)](https://en.wikipedia.org/wiki/Information_hiding)의 기반이 되는 개념이다.

상품 검색 방법이 변경되었을 때 주문 관리 로직까지 변경되어야 할 이유는 없다. 네트워크 연결의 재시도 정책이 변경되었을 때 View가 해당 정책을 이해해야 할 이유도 없다.

각 Model은 자신의 관심사에 해당하는 상태, 행동, 계산 방법을 소유한다. 다른 Model과 View는 공개된 인터페이스를 사용한다.

Behavon의 Port, Signal, Slot, Snapshot은 이러한 경계를 표현하는 수단이다.

Model은 내부 상태를 외부에 공개하는 대신 외부에서 요청할 수 있는 행동과 관찰할 수 있는 결과를 정의한다.

View의 구현은 Model의 내부 상태 구조와 계산 방법에 의존할 필요가 없다.

## 4. 관심사 분리와 정보 응집성

1974년 W. P. Stevens, G. J. Myers, L. L. Constantine은 [Structured Design](https://doi.org/10.1147/sj.132.0115)이라는 논문에서 프로그램의 복잡성을 줄이기 위한 모듈 설계 방법을 제시했다.

이와 관련된 소프트웨어공학의 개념이 [응집도(Cohesion)](https://en.wikipedia.org/wiki/Cohesion_%28computer_science%29)와 [결합도(Coupling)](https://en.wikipedia.org/wiki/Coupling_%28computer_programming%29)다.

응집도는 모듈 내부 요소들의 관련성을 나타내며, 결합도는 모듈 사이의 의존성을 나타낸다.

관련된 책임은 응집된 구조로 구성하고 모듈 사이의 불필요한 의존성은 줄이는 것이 모듈 설계의 원칙이다.

내가 시스템을 개발하면서 중요하게 생각하게 된 것은 하나의 행동을 이해하는 데 필요한 정보가 어디에 존재하는가 하는 문제다.

상태는 Store에 있고, 행동은 Action에 있으며, 상태 전이 규칙은 Reducer에 있고, 부수 효과는 Middleware에 있으며, 실행 조건은 View에 있는 구조를 생각해 보자.

하나의 행동을 이해하기 위해 여러 위치에 존재하는 정보를 종합해야 할 수 있다.

이러한 구조에서도 관심사에 따른 응집성을 확보할 수 있다. 문제는 기술적 역할에 따른 분리가 관심사에 따른 분리를 대신하는 경우다.

나는 하나의 관심사를 이해하는 데 필요한 정보가 여러 위치로 분산되는 현상을 정보 파편화(Information Fragmentation)라고 부른다.

정보 파편화는 코드의 이해와 변경에 비용을 발생시킨다.

- 행동의 원인을 파악하기 위해 여러 모듈을 탐색해야 한다.
- 실행 조건과 실행 내용을 서로 다른 위치에서 확인해야 한다.
- 상태의 변경 경로를 추적해야 한다.
- 하나의 관심사를 변경하기 위해 다른 관심사의 구현을 이해해야 한다.

내가 Hooks에 가치를 부여하는 이유는 관심사 분리와 정보 응집성을 함께 달성할 수 있기 때문이다.

Hooks는 클로저, 상태, 의존성, 부수 효과, 정리 작업을 결합한다.

하나의 함수 내부에서 여러 관심사를 독립적인 실행 단위로 구성하면서 필요한 정보를 공유할 수 있다.

관심사를 분리하기 위해 관련 정보까지 물리적으로 분리할 필요는 없다.

Behavon은 이러한 Hooks의 특성을 React의 표현 영역에서 분리하여 Model의 내부 설계에 적용한다.

## 5. Qt의 Signal-Slot과 Model의 합성

Model을 관심사에 따라 분리하면 Model 사이의 상호작용을 구성해야 한다.

내가 C++ 애플리케이션을 개발하면서 발견한 해법은 Qt의 [Signal-Slot](https://doc.qt.io/qt-6/signalsandslots.html)이었다.

[Signal-Slot](https://en.wikipedia.org/wiki/Signals_and_slots)은 이벤트를 발생시키는 주체와 이벤트에 반응하는 주체를 분리하고, 두 주체 사이의 연결을 구성하는 방식이다.

Signal을 발생시키는 객체는 해당 Signal을 수신하는 객체를 알 필요가 없다. 연결 관계는 외부에서 정의할 수 있다.

이 점에서 Signal-Slot은 [옵저버 패턴(Observer Pattern)](https://en.wikipedia.org/wiki/Observer_pattern)과 구별된다. 전형적인 옵저버 패턴에서는 관찰자가 관찰 대상을 참조하여 자신을 직접 등록한다. 관찰 대상은 관찰자를 몰라도 되지만, 관찰자는 관찰 대상을 알아야 한다.

Signal-Slot에서는 두 객체 바깥에서 연결을 정의할 수 있다. Signal을 발생시키는 객체도, Slot을 가진 객체도 서로를 알 필요가 없다. 누가 누구와 연결되는지는 두 객체를 함께 아는 쪽이 결정한다.

예를 들어 결제 Model은 결제가 완료되었다는 Signal을 발생시킨다. 주문 Model은 주문 상태를 변경하고, 알림 Model은 사용자에게 알림을 전달한다.

결제 Model이 주문 Model과 알림 Model의 구현을 알 필요는 없다.

각 Model은 자신의 책임에 해당하는 행동을 정의하고, Model 사이의 상호작용은 Signal과 Slot의 연결을 통해 구성한다.

Behavon의 Signal-Slot 구조는 Qt의 이러한 객체 간 통신 방식에서 영감을 받았다.

Behavon에서는 Port, Signal, Slot, `useConnect`를 사용하여 Model 사이의 연결을 구성한다.

다른 Model의 계산 결과를 관찰해야 하는 경우에는 `useModel`을 사용한다. 관찰 관계 없이 공개 인터페이스를 사용해야 하는 경우에는 `usePort`를 사용한다.

계산 의존 관계와 행동의 전달 관계는 서로 다른 관계다.

Model 사이의 상호작용을 구성하기 위해 하나의 전역 Store나 중앙 Dispatcher가 필요한 것은 아니다.

각 Model의 책임을 정의하고 필요한 관계를 연결하면 된다.

## 6. 계산과 표현의 실행 경계

나는 React를 사용하면서 렌더링 성능 문제를 경험한 경우가 드물다.

문제가 발생한 경우는 `requestAnimationFrame`이나 독립적인 반복문으로 처리할 계산을 Hook의 평가 구조에서 처리하려고 했을 때였다.
의존성을 잘못 지정하여 발생한 문제도 때때로 있었지만, 대부분 단편적인 실수로 복구 가능했고, 치명적인 문제로 발전한 경우는 없었다.

나는 데이터 처리 영역과 표현 영역을 분리하는 것을 애플리케이션 설계의 원칙으로 삼아 왔다.

데이터의 변경과 화면의 변경은 같은 사건이 아니다.

시뮬레이션은 시간 간격에 따라 실행된다. 네트워크 연결은 연결 상태와 외부 이벤트에 따라 동작한다. 데이터 집계는 입력 데이터의 변경에 따라 이루어진다. 비즈니스 로직은 명령과 상태 전이에 따라 실행된다.

이러한 계산에는 각자의 실행 조건과 주기가 존재한다.

이들을 React 컴포넌트의 렌더링 주기에 종속시킬 필요는 없다.

Behavon에서 Model의 내부 상태가 변경되었다는 사실이 React에 해당 상태를 전달해야 한다는 의미는 아니다.

Model은 `useSnapshot`을 통해 외부에 공개할 값을 발행한다. View는 표현에 필요한 Snapshot을 구독한다.

React에서는 [`useSyncExternalStore`](https://react.dev/reference/react/useSyncExternalStore)를 통해 이러한 외부 상태를 구독할 수 있다.

Model의 평가와 View의 렌더링은 서로 다른 실행 경계를 가진다.

이 구조는 모든 연산의 실행 속도를 향상시키는 것을 목적으로 하지 않는다. Behavon의 Hook 런타임에도 Model 평가, 의존성 비교, 상태 확정에 따른 비용이 존재한다.

이 구조의 목적은 계산과 표현 사이의 불필요한 결합을 제거하는 것이다.

렌더링 최적화와 애플리케이션의 상태 구조 설계는 구분해야 한다.

## 7. Context와 Props의 사용 범위

Props는 컴포넌트를 구성하고 표현에 필요한 정보를 전달하는 수단이다.

Context는 테마, 언어 설정, 서비스 참조 등 특정 컴포넌트 범위에서 공유하는 정보를 제공하는 수단이다.

Model의 안정적인 참조를 Props나 Context로 전달하는 행위 자체가 불필요한 렌더링을 발생시키는 것은 아니다. React의 Context 소비자는 [Provider의 값이 변경될 때](https://react.dev/reference/react/useContext) 해당 변경에 반응한다.

내가 권장하지 않는 것은 Context와 Props를 사용하여 React 컴포넌트 트리를 애플리케이션 전체의 상태 및 행동 전파 체계로 만드는 것이다.

애플리케이션의 진입점에서 Model을 생성하고 필요한 View에 참조를 제공하는 것과, 하나의 전역 Model을 최상위 컴포넌트에서 공유하고 모든 하위 컴포넌트가 이를 사용하는 것은 서로 다른 구조다.

전자는 [의존성 주입(Dependency Injection)](https://en.wikipedia.org/wiki/Dependency_injection)을 통해 필요한 관계를 구성하는 방식이다.

후자는 Model의 접근 범위와 배포 구조를 View 계층에 결합시킬 수 있다.

Model 인스턴스가 하나만 존재하는 것도 문제의 기준이 아니다.

서로 다른 책임을 하나의 Model에 집중시키고 이를 애플리케이션 전체의 접근 경계로 사용하는 것이 문제다.

Behavon에서는 View의 구성 구조를 Model의 구성 기준으로 사용하지 않기를 권장한다.

## 8. Behavon에서 권장하는 아키텍처

Behavon에서는 Model의 구성 구조와 View의 구성 구조를 분리한다.

![Model 구조와 View 구조](./images/model-view-architecture.svg)

Model 사이의 관계는 애플리케이션의 상태, 행동, 계산 관계를 기준으로 구성한다.

View 사이의 관계는 화면의 표현과 포함 관계를 기준으로 구성한다.

각 View는 자신에게 필요한 Model의 공개 인터페이스와 Snapshot에 연결된다.

하나의 Model을 여러 View가 관찰할 수 있으며, 하나의 View가 여러 Model의 Snapshot을 구독할 수도 있다.

View의 배치가 변경되어도 Model의 구성 관계를 변경할 필요는 없다.

Model의 내부 계산 방법이 변경되어도 공개 인터페이스가 유지된다면 View의 구현을 변경할 필요는 없다.

이를 위한 Behavon의 사용 원칙은 다음과 같다.

- 애플리케이션 전체의 상태와 행동을 하나의 전역 Model에 집중시키지 않는다.
- Model은 View의 계층이 아닌 애플리케이션의 관심사를 기준으로 구성한다.
- Model의 내부 상태와 외부에 공개할 정보를 구분한다.
- Model 사이의 계산 관계는 `useModel`을 통해 구성한다.
- Model 사이의 행동 전달 관계는 Port, Signal, Slot, `useConnect`를 통해 구성한다.
- View는 표현에 필요한 Snapshot을 구독한다.
- View는 공개된 Signal을 통해 Model에 행동을 요청한다.
- 표현 영역에 속하는 상태와 행동은 View에서 관리한다.
- Context와 Props를 애플리케이션 전체의 반응형 상태 전파 체계로 사용하지 않는다.

이 원칙은 Model과 View를 일대일로 대응시키라는 의미가 아니다.

Model의 구조와 View의 구조를 각각의 책임에 따라 구성하고 필요한 관계를 연결하라는 것이다.

## 9. AI 에이전트와 정보 응집성

Hooks는 보일러플레이트와 의존성 관리에 따른 작성 비용을 가진다. 나 역시 이러한 비용을 인정한다.

그러나 코드를 작성하는 비용과 코드를 이해하는 비용은 구분해야 한다.

AI 에이전트는 반복적인 코드와 의존성 배열의 작성을 지원할 수 있다.

나는 이러한 개발 환경에서 코드의 작성량보다 코드의 행동을 이해하는 데 필요한 정보의 범위에 더 높은 가치를 부여한다.

관련 정보가 응집되어 있다면 사람과 에이전트는 해당 관심사의 상태, 실행 조건, 행동을 같은 범위에서 확인할 수 있다.

관련 정보가 여러 모듈에 파편화되어 있다면 다른 모듈을 탐색하고 정보 사이의 관계를 파악해야 한다.

명시적인 의존성은 작성 비용을 발생시키지만 코드의 실행 관계에 관한 정보를 제공한다.

보일러플레이트의 감소와 정보 응집성의 확보는 서로 다른 설계 목표다.

AI 에이전트가 코드 작성에 참여하는 환경에서는 두 목표에 부여하는 가치도 달라질 수 있다.

나는 Hooks의 작성 비용을 줄이기 위해 관심사 분리와 정보 응집성이라는 특성을 포기하고 싶지 않다.

## 맺으며

Behavon은 MVC, Qt의 Signal-Slot, React의 Hooks에서 얻은 설계 경험을 바탕으로 만들어졌다.

MVC는 시스템의 책임을 분리하는 원리를 제공한다.

Qt의 Signal-Slot은 독립적인 행동 주체의 상호작용을 구성하는 방법을 제공한다.

Hooks는 하나의 행동 주체 내부에서 관심사를 분리하고 관련 정보를 응집시키는 방법을 제공한다.

Behavon은 이 세 가지 개념을 Model의 설계와 합성에 적용한다.

나는 Behavon이 애플리케이션의 모든 상태와 행동을 담는 전역 Store로 사용되는 것을 권장하지 않는다.

React의 컴포넌트 트리는 화면의 구성 구조다. Model의 구조는 애플리케이션이 해결하려는 문제를 반영해야 한다.

Model의 구조를 View의 구조에 종속시키지 마라.

각자의 책임에 따라 구성하고 필요한 관계를 연결하라.

## 참고 문헌

### 원전 및 학술 논문

- Reenskaug, T. (1979). [Models–Views–Controllers](https://doi.org/10.5281/zenodo.3676092). Xerox PARC.
- Parnas, D. L. (1972). [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623). Communications of the ACM, 15(12), 1053–1058.
- Stevens, W. P., Myers, G. J., & Constantine, L. L. (1974). [Structured Design](https://doi.org/10.1147/sj.132.0115). IBM Systems Journal, 13(2), 115–139.
- Gamma, E., Helm, R., Johnson, R., & Vlissides, J. (1994). Design Patterns: Elements of Reusable Object-Oriented Software. Addison-Wesley.

### 소프트웨어공학 개념

- [Model–View–Controller](https://en.wikipedia.org/wiki/Model%E2%80%93view%E2%80%93controller)
- [Separation of Concerns](https://en.wikipedia.org/wiki/Separation_of_concerns)
- [Information Hiding](https://en.wikipedia.org/wiki/Information_hiding)
- [Cohesion](https://en.wikipedia.org/wiki/Cohesion_%28computer_science%29)
- [Coupling](https://en.wikipedia.org/wiki/Coupling_%28computer_programming%29)
- [Observer Pattern](https://en.wikipedia.org/wiki/Observer_pattern)
- [Signals and Slots](https://en.wikipedia.org/wiki/Signals_and_slots)
- [Dependency Injection](https://en.wikipedia.org/wiki/Dependency_injection)

### 기술 문서

- [Qt — Signals & Slots](https://doc.qt.io/qt-6/signalsandslots.html)
- [React — useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)
- [React — useContext](https://react.dev/reference/react/useContext)
- [Behavon](https://github.com/behavon/behavon)
- [Behavon — 주요 개념](https://github.com/behavon/behavon/blob/main/docs/ko/core-concepts.md)
