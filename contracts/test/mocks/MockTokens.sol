// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// 6-decimal stand-in for USDC in local tests.
contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

interface ISettle {
    function settle(uint256) external;
    function withdrawDeposit(uint256) external;
    function fund(uint256) external;
    function markUnassessed(uint256) external;
}

/// A token that tries to reenter the pass contract while a transfer is in progress.
contract ReentrantToken is ERC20 {
    ISettle public target;
    uint256 public passId;
    uint8 public mode; // 0 off, 1 settle, 2 withdraw, 3 fund, 4 markUnassessed
    bool public attempted;
    bool public reentryBlocked;

    constructor() ERC20("Evil", "EVIL") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target_, uint256 passId_, uint8 mode_) external {
        target = ISettle(target_);
        passId = passId_;
        mode = mode_;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (mode != 0 && from != address(0) && !attempted) {
            attempted = true;
            if (mode == 1) {
                try target.settle(passId) {} catch { reentryBlocked = true; }
            } else if (mode == 2) {
                try target.withdrawDeposit(passId) {} catch { reentryBlocked = true; }
            } else if (mode == 4) {
                try target.markUnassessed(passId) {} catch { reentryBlocked = true; }
            } else {
                try target.fund(passId) {} catch { reentryBlocked = true; }
            }
        }
    }
}

/// A token whose transfers return false instead of reverting, to check safe-transfer handling.
contract FalseReturnToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public failing;

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function setFailing(bool v) external {
        failing = v;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        if (failing) return false;
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address from, address to, uint256 a) external returns (bool) {
        if (failing) return false;
        allowance[from][msg.sender] -= a;
        balanceOf[from] -= a;
        balanceOf[to] += a;
        return true;
    }
}
